-- DRAFT 90, NOT APPLIED. Managers for one location. A person on the team can be tied to one or more of the business's locations and then only sees and changes the work of those.
-- Needs draft 89 first (it adds the location to two of its functions). Nothing changes for anybody until a business ties a person to a location, and staff logins themselves are still switched off.
--
-- What it adds
--   1. Orders, customer requests, appointment requests, appointments and leads can belong to a location (client_locations, migration 132). Empty = the whole business.
--   2. How a new one gets its location: a lead from the message button on a location's own page; an appointment from the person who was booked; everything else from the business's rule
--      "new work goes to ..." (client_place_rules), or by hand (place_my_...).
--   3. nxq_enterprise_members.location_scope, empty until now, holds the locations of a person. An empty list is the whole business, as today.
-- Why it is safe
--   The one door, staff_do(), stays the only way in. For a tied person it asks one more thing of every action: client_staff_actions.places. 'item' = the order, request, appointment or lead named in
--   the call must belong to one of their locations; 'sorted' = the function itself leaves out everything else, also in its counts; 'shared' = the same for the whole business and only to look at.
--   No word there = closed, so an action that is added later stays closed for them until somebody thinks about locations.
--   The two tables staff read directly (orders, appointments) get the same condition in their read rule. Reports are about the whole business and are closed for them, products can only be looked at.
--   A person whose locations were all deleted sees nothing. They never fall back to the whole business.
-- Undo: update public.nxq_enterprise_members set location_scope = '[]' where location_scope <> '[]'; (everybody works for the whole business again)
-- Test: 90_managers_per_location.test.sql, scripts/test-places.mjs

-- ---- 1. Where work belongs ----
alter table public.commerce_orders add column if not exists location_id uuid references public.client_locations(id) on delete set null;
alter table public.commerce_customer_requests add column if not exists location_id uuid references public.client_locations(id) on delete set null;
alter table public.booking_appointment_requests add column if not exists location_id uuid references public.client_locations(id) on delete set null;
alter table public.booking_confirmed_appointments add column if not exists location_id uuid references public.client_locations(id) on delete set null;
alter table public.booking_staff_profiles add column if not exists location_id uuid references public.client_locations(id) on delete set null;
create index if not exists commerce_orders_location_idx on public.commerce_orders(location_id) where location_id is not null;
create index if not exists commerce_customer_requests_location_idx on public.commerce_customer_requests(location_id) where location_id is not null;
create index if not exists booking_appointment_requests_location_idx on public.booking_appointment_requests(location_id) where location_id is not null;
create index if not exists booking_confirmed_appointments_location_idx on public.booking_confirmed_appointments(location_id) where location_id is not null;
create index if not exists booking_staff_profiles_location_idx on public.booking_staff_profiles(location_id) where location_id is not null;
create index if not exists client_leads_assigned_location_idx on public.client_leads(assigned_location_id) where assigned_location_id is not null;
-- client_leads has the column since migration 133, without a link to the locations. "not valid": old rows are not looked at, a deleted location still empties it.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'client_leads_assigned_location_fkey') then
    alter table public.client_leads add constraint client_leads_assigned_location_fkey foreign key (assigned_location_id) references public.client_locations(id) on delete set null not valid;
  end if;
end $$;

alter table public.client_staff_invites add column if not exists location_scope jsonb not null default '[]'::jsonb check (jsonb_typeof(location_scope) = 'array');
alter table public.client_staff_actions add column if not exists places text check (places in ('item', 'sorted', 'shared'));
comment on column public.client_staff_actions.places is 'For a person tied to locations: item = the thing in the call must be theirs, sorted = the function leaves the rest out, shared = the same for everybody and only to look at, empty = closed.';

create table if not exists public.client_place_rules (
  client_id uuid primary key references public.clients(id) on delete cascade,
  orders_to uuid references public.client_locations(id) on delete set null,
  bookings_to uuid references public.client_locations(id) on delete set null,
  leads_to uuid references public.client_locations(id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.client_place_rules is 'Which location new orders, appointment requests and leads go to when nothing else says so. Empty = the main account decides each time.';
create index if not exists client_place_rules_orders_idx on public.client_place_rules(orders_to);
create index if not exists client_place_rules_bookings_idx on public.client_place_rules(bookings_to);
create index if not exists client_place_rules_leads_idx on public.client_place_rules(leads_to);
alter table public.client_place_rules enable row level security;
revoke all on public.client_place_rules from public, anon, authenticated;

-- ---- 2. New work gets its location ----
-- One small function per kind of work. None of them can stop an order, a booking or a message: without a rule the location stays empty.
create or replace function public.nxq_place_new_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null then
    select l.id into new.location_id from public.client_place_rules r join public.client_locations l on l.id = r.orders_to and l.client_id = r.client_id and l.status = 'active' where r.client_id = new.client_id;
  end if;
  return new;
end;
$$;
drop trigger if exists nxq_place_new_order on public.commerce_orders;
create trigger nxq_place_new_order before insert on public.commerce_orders for each row execute function public.nxq_place_new_order();
drop trigger if exists nxq_place_new_order on public.commerce_customer_requests;
create trigger nxq_place_new_order before insert on public.commerce_customer_requests for each row execute function public.nxq_place_new_order();

create or replace function public.nxq_place_new_booking()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null and new.staff_profile_id is not null then
    select p.location_id into new.location_id from public.booking_staff_profiles p where p.id = new.staff_profile_id and p.client_id = new.client_id;
  end if;
  if new.location_id is null then
    select l.id into new.location_id from public.client_place_rules r join public.client_locations l on l.id = r.bookings_to and l.client_id = r.client_id and l.status = 'active' where r.client_id = new.client_id;
  end if;
  return new;
end;
$$;
drop trigger if exists nxq_place_new_booking on public.booking_appointment_requests;
create trigger nxq_place_new_booking before insert on public.booking_appointment_requests for each row execute function public.nxq_place_new_booking();

-- An appointment is where its request is. A request without a location takes the one of the person who was given the appointment.
create or replace function public.nxq_place_new_appointment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.location_id is null and new.request_id is not null then
    select q.location_id into new.location_id from public.booking_appointment_requests q where q.id = new.request_id and q.client_id = new.client_id;
  end if;
  if new.location_id is null then
    select p.location_id into new.location_id from public.booking_staff_profiles p where p.id = new.resource_id and p.client_id = new.client_id;
    if new.location_id is not null and new.request_id is not null then update public.booking_appointment_requests q set location_id = new.location_id where q.id = new.request_id and q.client_id = new.client_id; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists nxq_place_new_appointment on public.booking_confirmed_appointments;
create trigger nxq_place_new_appointment before insert on public.booking_confirmed_appointments for each row execute function public.nxq_place_new_appointment();

create or replace function public.nxq_place_new_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_location_id is null and new.location_id is not null then -- the page the message was written from
    select l.id into new.assigned_location_id from public.client_locations l where l.id = new.location_id and l.client_id = new.client_id and l.status = 'active';
  end if;
  if new.assigned_location_id is null then
    select l.id into new.assigned_location_id from public.client_place_rules r join public.client_locations l on l.id = r.leads_to and l.client_id = r.client_id and l.status = 'active' where r.client_id = new.client_id;
  end if;
  return new;
end;
$$;
drop trigger if exists nxq_place_new_lead on public.client_leads;
create trigger nxq_place_new_lead before insert on public.client_leads for each row execute function public.nxq_place_new_lead();

-- ---- 3. Who works where ----
-- The locations of the signed-in staff member. Null: the whole business (or not staff at all, then nothing else lets them in anyway).
create or replace function public.nxq_staff_places()
returns uuid[] language sql stable security definer set search_path = public as $$
  select case when m.location_scope <> '[]'::jsonb then array(select x::uuid from jsonb_array_elements_text(m.location_scope) x) end
  from public.nxq_staff_me() me join public.nxq_enterprise_members m on m.id = me.member_id;
$$;
-- The same inside a function that staff_do() runs for the business. staff_do() writes it into the request; it is signed or written by us, never by the person.
create or replace function public.nxq_work_places()
returns uuid[] language sql stable set search_path = public as $$
  select case when jsonb_typeof(c.claims->'staff_places') = 'array' then array(select x::uuid from jsonb_array_elements_text(c.claims->'staff_places') x) end
  from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb as claims) c;
$$;
create or replace function public.nxq_places_in_use(target_client_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.nxq_enterprise_members m where m.client_id = target_client_id and m.status in ('active', 'suspended') and m.location_scope <> '[]'::jsonb)
    or exists (select 1 from public.client_staff_invites i where i.client_id = target_client_id and i.location_scope <> '[]'::jsonb)
    or exists (select 1 from public.client_place_rules r where r.client_id = target_client_id and coalesce(r.orders_to, r.bookings_to, r.leads_to) is not null)
    or exists (select 1 from public.booking_staff_profiles p where p.client_id = target_client_id and p.location_id is not null);
$$;
-- Does the order, request, appointment or lead in this call belong to one of these locations? An action this does not know is a no.
create or replace function public.nxq_staff_item_here(target_client_id uuid, act text, given jsonb, here uuid[])
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if act in ('update_my_commerce_order', 'confirm_my_direct_payment_order', 'confirm_my_late_direct_payment') then
    return exists (select 1 from public.commerce_orders o where o.client_id = target_client_id and o.id::text = given->>'order_uuid' and o.location_id = any (here));
  elsif act = 'update_my_commerce_customer_request' then
    return exists (select 1 from public.commerce_customer_requests r where r.client_id = target_client_id and r.id::text = given->>'request_id' and r.location_id = any (here));
  elsif act in ('update_my_booking_request', 'confirm_my_booking_request') then
    return exists (select 1 from public.booking_appointment_requests q where q.client_id = target_client_id and q.id::text = coalesce(given->>'request_id_value', given->>'p_request_id') and q.location_id = any (here));
  elsif act in ('cancel_my_booking_appointment', 'move_my_booking_appointment', 'mark_my_booking_visit') then
    return exists (select 1 from public.booking_confirmed_appointments a where a.client_id = target_client_id and a.id::text = given->>'p_appointment_id' and a.location_id = any (here));
  elsif act = 'current_client_update_lead_status' then
    return exists (select 1 from public.client_leads l where l.client_id = target_client_id and l.id::text = given->>'target_lead_id' and l.assigned_location_id = any (here));
  end if;
  return false;
end;
$$;
revoke all on function public.nxq_work_places(), public.nxq_places_in_use(uuid), public.nxq_staff_item_here(uuid, text, jsonb, uuid[]),
  public.nxq_place_new_order(), public.nxq_place_new_booking(), public.nxq_place_new_appointment(), public.nxq_place_new_lead() from public, anon, authenticated;
revoke all on function public.nxq_staff_places() from public, anon;
grant execute on function public.nxq_staff_places() to authenticated; -- the read rules below ask it

update public.client_staff_actions a set places = v.places from (values
  ('update_my_commerce_order', 'item'), ('confirm_my_direct_payment_order', 'item'), ('confirm_my_late_direct_payment', 'item'), ('update_my_commerce_customer_request', 'item'),
  ('update_my_booking_request', 'item'), ('confirm_my_booking_request', 'item'), ('cancel_my_booking_appointment', 'item'), ('move_my_booking_appointment', 'item'), ('mark_my_booking_visit', 'item'),
  ('current_client_update_lead_status', 'item'),
  ('get_my_commerce_orders_page', 'sorted'), ('get_my_commerce_order_numbers', 'sorted'), ('list_my_commerce_customer_requests', 'sorted'), ('list_my_booking_requests', 'sorted'), ('get_my_booking_setup', 'sorted'),
  ('current_client_leads_page', 'sorted'),
  ('get_my_commerce_request_settings', 'shared'), ('get_my_booking_customer_emails', 'shared'), ('get_my_commerce_catalog', 'shared'), ('get_my_commerce_categories', 'shared'), ('get_my_commerce_inventory', 'shared'),
  ('get_my_commerce_product_images', 'shared'), ('get_my_commerce_store_numbers', 'shared')
) v(action, places) where v.action = a.action;

-- Reports are about the whole business.
create or replace function public.nxq_staff_client(target_area text)
returns uuid language sql stable security definer set search_path = public as $$
  select me.client_id from public.nxq_staff_me() me
  where not me.needs_two_step and exists (select 1 from public.client_staff_roles r where r.role_key = me.role_key and r.area = target_area)
    and (target_area <> 'reports' or public.nxq_staff_places() is null);
$$;
alter policy staff_read_orders on public.commerce_orders using (client_id = (select public.nxq_staff_client('orders')) and ((select public.nxq_staff_places()) is null or location_id = any ((select public.nxq_staff_places())::uuid[])));
alter policy staff_read_appointments on public.booking_confirmed_appointments using (client_id = (select public.nxq_staff_client('bookings')) and ((select public.nxq_staff_places()) is null or location_id = any ((select public.nxq_staff_places())::uuid[])));

-- ---- 4. The door, with one more question ----
-- As in migration 348; new are `here`, the block about locations and the locations in the request.
create or replace function public.staff_do(action text, details jsonb DEFAULT '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  here uuid[]; -- the locations this person works at, null for the whole business
  act text := staff_do.action; given jsonb := coalesce(staff_do.details, '{}'::jsonb);
  me record; rule public.client_staff_actions%rowtype; fn record; fn_id oid; fits integer; answer jsonb; about_value text;
  old_claims text := coalesce(current_setting('request.jwt.claims', true), ''); old_sub text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  if auth.uid() is null or auth.role() <> 'authenticated' then raise insufficient_privilege using message = 'Please sign in.'; end if;
  select * into me from public.nxq_staff_me();
  if not found then raise insufficient_privilege using message = 'This login has no access to a business right now.', hint = 'staff_no_access'; end if;
  if me.needs_two_step then raise insufficient_privilege using message = 'Your business asks for two-step login. Set it up first.', hint = 'staff_two_step'; end if;
  here := public.nxq_staff_places();
  if jsonb_typeof(given) <> 'object' then raise exception 'Details must be an object.'; end if;

  select * into rule from public.client_staff_actions a where a.action = act;
  if rule.action is null then raise insufficient_privilege using message = 'Only the main account can do this.', hint = 'staff_not_allowed'; end if;
  -- An action that is on the list but asks for more than the everyday part of it.
  if act = 'update_my_commerce_order' and given->>'next_fulfillment_status' = 'refunded' then rule.area := 'money'; end if;
  if not exists (select 1 from public.client_staff_roles r where r.role_key = me.role_key and r.area = rule.area and (rule.level = 'see' or r.level = 'change')) then
    raise insufficient_privilege using message = 'Your role cannot do this. Ask the main account.', hint = 'staff_not_allowed';
  end if;
  -- Somebody who works at certain locations: only actions that keep to a location, or only look at what everybody shares. An action without a word about locations is closed.
  if here is not null then
    if rule.places is null then raise insufficient_privilege using message = 'This is for people who work for the whole business.', hint = 'staff_not_allowed'; end if;
    if rule.places = 'item' and not public.nxq_staff_item_here(me.client_id, act, given, here) then raise insufficient_privilege using message = 'This belongs to another location.', hint = 'staff_other_place'; end if;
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
  perform set_config('request.jwt.claims', jsonb_build_object('sub', me.main_login, 'role', 'authenticated', 'aal', coalesce(auth.jwt()->>'aal', 'aal1'), 'staff_member', me.member_id, 'staff_places', here)::text, true);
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

-- As in migration 348, plus the locations. For a tied person products can only be looked at and there are no reports.
create or replace function public.my_staff_access()
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare me record; here uuid[] := public.nxq_staff_places();
begin
  if auth.uid() is null then return null; end if;
  select * into me from public.nxq_staff_me();
  if not found then
    return case when exists (select 1 from public.nxq_enterprise_members m where m.auth_user_id = auth.uid() and m.status in ('active', 'suspended')) then jsonb_build_object('paused', true) end;
  end if;
  return jsonb_build_object('paused', false, 'client_id', me.client_id, 'business_name', (select c.business_name from public.clients c where c.id = me.client_id), 'name', me.who, 'role', me.role_key,
    'needs_two_step', me.needs_two_step,
    'areas', (select jsonb_object_agg(r.area, case when here is not null and r.area = 'products' then 'see' else r.level end) from public.client_staff_roles r where r.role_key = me.role_key and (here is null or r.area <> 'reports')),
    'everywhere', here is null,
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.display_name) order by l.is_primary desc, l.display_name, l.id), '[]'::jsonb) from public.client_locations l where l.client_id = me.client_id and case when here is null then l.status = 'active' else l.id = any (here) end),
    'places_in_use', public.nxq_places_in_use(me.client_id),
    'parts', jsonb_build_object('store', public.client_has_product(me.client_id, 'commerce'), 'booking', public.client_has_product(me.client_id, 'booking'),
      'website', exists (select 1 from public.client_products p where p.client_id = me.client_id and p.status = 'active' and p.product_family_slug in ('business', 'menu', 'property', 'multi-location', 'enterprise-systems'))));
end;
$$;

-- ---- 5. Lists that leave out other locations ----
-- The functions of draft 89 and of migrations 219, 283 and later, each with the location in the answer and one more condition. For the main account and everybody who works for the whole business the condition is empty.
create or replace function public.get_my_commerce_orders_page(p_show text default 'all', p_search text default '', p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  here uuid[] := public.nxq_work_places(); -- null: the whole business
  store uuid; most integer := least(greatest(coalesce(p_limit, 50), 1), 500); shown text := coalesce(p_show, 'all'); found uuid[]; matching bigint;
  words text[] := array(select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%' from regexp_split_to_table(lower(left(coalesce(p_search, ''), 80)), '\s+') w where w <> '');
begin
  if public.current_client_id() is null then raise exception 'Client workspace not found.'; end if;
  if shown not in ('all', 'open', 'unpaid', 'to_send') then raise exception 'Unknown view.'; end if;
  store := public.ensure_my_commerce_storefront();

  with fits as (
    select o.id, coalesce(o.placed_at, o.created_at) as at from public.commerce_orders o
    where o.storefront_id = store and (here is null or o.location_id = any (here))
      and case shown
        when 'open' then o.fulfillment_stage in ('new', 'processing', 'ready_for_pickup', 'shipped')
        when 'unpaid' then not coalesce(o.is_test, false) and o.payment_status not in ('paid', 'refunded', 'partially_refunded') and o.fulfillment_stage not in ('cancelled', 'refunded')
        when 'to_send' then not coalesce(o.is_test, false) and o.payment_status in ('paid', 'partially_refunded') and o.fulfillment_stage in ('new', 'processing')
        else true end
      and (words = '{}' or lower(concat_ws(' ', o.order_number, o.customer_name, o.customer_email)) like all (words))
  )
  select (select count(*) from fits), array(select f.id from fits f order by f.at desc, f.id limit most) into matching, found;

  return jsonb_build_object(
    'matching', matching,
    'summary', (select jsonb_build_object('orders', count(*), 'new_orders', count(*) filter (where o.fulfillment_stage = 'new'),
        'open_orders', count(*) filter (where o.fulfillment_stage in ('new', 'processing', 'ready_for_pickup', 'shipped')), 'completed_orders', count(*) filter (where o.fulfillment_stage = 'delivered'))
      from public.commerce_orders o where o.storefront_id = store and (here is null or o.location_id = any (here))),
    -- The same fields as get_my_commerce_orders(), and the location.
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'customer_name', coalesce(o.customer_name, 'Customer'), 'customer_email', o.customer_email, 'currency', o.currency_code,
        'subtotal', o.subtotal, 'total', o.grand_total, 'payment_status', o.payment_status, 'fulfillment_status', o.fulfillment_stage, 'tracking_number', o.tracking_number,
        'fulfillment_note', o.fulfillment_note, 'is_test', o.is_test, 'location_id', o.location_id, 'placed_at', coalesce(o.placed_at, o.created_at), 'updated_at', o.updated_at,
        'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'product_name', i.product_name, 'variant_title', i.variant_name, 'sku', i.sku, 'quantity', i.quantity,
          'unit_price', i.unit_price, 'line_total', i.line_total) order by i.created_at) from public.commerce_order_items i where i.order_id = o.id), '[]'::jsonb),
        'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'event_type', e.event_type, 'from_status', e.from_status, 'to_status', e.to_status, 'note', e.note,
          'created_at', e.created_at) order by e.created_at desc) from public.commerce_order_events e where e.order_id = o.id), '[]'::jsonb)
      ) order by coalesce(o.placed_at, o.created_at) desc, o.id) from public.commerce_orders o where o.id = any (found)), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_my_commerce_order_numbers(p_day_start timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  here uuid[] := public.nxq_work_places(); -- null: the whole business
  store uuid; today timestamptz := coalesce(p_day_start, date_trunc('day', now()));
begin
  if public.current_client_id() is null then raise exception 'Client workspace not found.'; end if;
  store := public.ensure_my_commerce_storefront();
  return (
    with o as (select k.id, k.order_number, k.payment_status as paid, k.fulfillment_stage as stage, coalesce(k.is_test, false) as practice, coalesce(k.placed_at, k.created_at) as at from public.commerce_orders k where k.storefront_id = store and (here is null or k.location_id = any (here)))
    select jsonb_build_object(
      'ever', count(*), 'orders', count(*) filter (where not practice), 'placed_today', count(*) filter (where not practice and at >= today),
      'unpaid', count(*) filter (where not practice and paid not in ('paid', 'refunded', 'partially_refunded') and stage not in ('cancelled', 'refunded')),
      'awaiting_payment', count(*) filter (where not practice and paid = 'pending' and stage in ('new', 'processing')),
      'to_send', count(*) filter (where not practice and paid in ('paid', 'partially_refunded') and stage in ('new', 'processing')),
      'ready_for_pickup', count(*) filter (where not practice and stage = 'ready_for_pickup'),
      'to_send_next', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'order_number', n.order_number, 'placed_at', n.at) order by n.at, n.id)
        from (select * from o where not practice and paid in ('paid', 'partially_refunded') and stage in ('new', 'processing') order by at, id limit 20) n), '[]'::jsonb))
    from o
  );
end;
$$;

create or replace function public.list_my_commerce_customer_requests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  here uuid[] := public.nxq_work_places(); -- null: the whole business
  v_client_id uuid;
begin
  select id into v_client_id from public.clients where auth_user_id = auth.uid() limit 1;
  if v_client_id is null then raise exception 'Client workspace not found'; end if;

  return coalesce((
    select jsonb_agg(
      to_jsonb(r) || jsonb_build_object(
        'reference_images', coalesce((
          select jsonb_agg(jsonb_build_object(
            'client_file_id', rf.client_file_id,
            'file_name', rf.customer_file_name,
            'scan_status', coalesce(s.status, 'pending'),
            'quarantine_status', coalesce(s.quarantine_status, 'restricted')
          ) order by rf.created_at)
          from public.commerce_customer_request_reference_files rf
          left join public.client_file_security_scans s
            on s.client_file_id = rf.client_file_id and s.client_id = rf.client_id
          where rf.request_id = r.id and rf.client_id = v_client_id
        ), '[]'::jsonb)
      ) order by r.created_at desc
    )
    from public.commerce_customer_requests r
    where r.client_id = v_client_id and (here is null or r.location_id = any (here))
  ), '[]'::jsonb);
end;
$$;

create or replace function public.list_my_booking_requests(status_value text DEFAULT NULL::text, limit_value integer DEFAULT 50)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  here uuid[] := public.nxq_work_places(); -- null: the whole business
  workspace public.booking_workspaces%rowtype;
  wanted text := nullif(btrim(coalesce(status_value, '')), '');
begin
  workspace := public.nxq_my_booking_workspace();
  if workspace.id is null then return '[]'::jsonb; end if;
  if wanted is not null and wanted not in ('requested', 'needs_review', 'declined', 'cancelled') then raise exception 'Unknown request filter.'; end if;
  return coalesce((
    select jsonb_agg(row_json order by created_at desc) from (
      select q.created_at, jsonb_build_object(
        'id', q.id, 'request_code', q.request_code, 'status', q.status,
        'service_name', s.name, 'requested_start_at', q.requested_start_at, 'requested_end_at', q.requested_end_at, 'timezone', q.timezone,
        'contact_name', q.contact_name, 'contact_email', q.contact_email, 'contact_phone', q.contact_phone, 'notes', q.notes,
        'location_id', q.location_id, 'owner_note', q.metadata ->> 'owner_note', 'created_at', q.created_at,
        'staff_name', (select p.display_name from public.booking_staff_profiles p where p.id = q.staff_profile_id and p.workspace_id = q.workspace_id),
        'confirmed', exists (select 1 from public.booking_confirmed_appointments a where a.request_id = q.id and a.status = 'confirmed')) as row_json
      from public.booking_appointment_requests q
      left join public.booking_service_definitions s on s.id = q.service_definition_id
      where q.workspace_id = workspace.id and (wanted is null or q.status = wanted) and (here is null or q.location_id = any (here))
      order by q.created_at desc
      limit least(greatest(coalesce(limit_value, 50), 1), 200)
    ) latest
  ), '[]'::jsonb);
end;
$$;

create or replace function public.nxq_booking_setup_json(workspace_id_value uuid)
returns jsonb
language sql
stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'has_workspace', true,
    'status', w.status,
    'timezone', w.timezone,
    'public_slug', w.public_slug,
    'public_enabled', w.public_enabled,
    'display_name', w.display_name,
    'intro', w.intro,
    'minimum_lead_minutes', w.minimum_lead_minutes,
    'maximum_advance_days', w.maximum_advance_days,
    'cancellation_policy', w.cancellation_policy,
    'services', coalesce((select jsonb_agg(jsonb_build_object('service_key', s.service_key, 'name', s.name, 'duration_minutes', s.duration_minutes, 'active', s.active) order by s.created_at) from public.booking_service_definitions s where s.workspace_id = w.id), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start', to_char(r.start_local, 'HH24:MI'), 'end', to_char(r.end_local, 'HH24:MI')) order by r.weekday, r.start_local) from public.booking_availability_rules r where r.workspace_id = w.id and r.staff_profile_id is null and r.active), '[]'::jsonb),
    'new_requests', (select count(*) from public.booking_appointment_requests q where q.workspace_id = w.id and q.status = 'requested' and (public.nxq_work_places() is null or q.location_id = any (public.nxq_work_places()))
      and not exists (select 1 from public.booking_confirmed_appointments a where a.request_id = q.id and a.status = 'confirmed'))
  )
  from public.booking_workspaces w where w.id = workspace_id_value
$$;

create or replace function public.current_client_leads_page(target_view text DEFAULT 'open'::text, page_limit integer DEFAULT 50, page_offset integer DEFAULT 0)
returns jsonb
language plpgsql
stable security definer
set search_path = public
as $$
declare
  here uuid[] := public.nxq_work_places(); -- null: the whole business
  client_id_value uuid;
  view_value text:=lower(btrim(coalesce(target_view,'open')));
  limit_value integer:=least(greatest(coalesce(page_limit,50),1),100);
  offset_value integer:=greatest(coalesce(page_offset,0),0);
  rows_value jsonb;
  fetched_count integer;
begin
  if auth.role()<>'authenticated' or auth.uid() is null then
    raise exception 'Authenticated client access required.';
  end if;

  select id into client_id_value
  from public.clients
  where auth_user_id=auth.uid()
  order by created_at desc
  limit 1;

  if client_id_value is null then
    raise exception 'Client account was not found.';
  end if;

  if view_value not in ('open','all','new','contacted','qualified','won','lost','spam','archived') then
    raise exception 'Unsupported lead view.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.created_at desc,page_row.id desc),'[]'::jsonb), count(*)
  into rows_value,fetched_count
  from (
    select
      l.id,l.lead_code,l.status,l.urgency,l.service_key,l.contact_name,
      l.contact_email,l.contact_phone,l.message,l.lead_score,l.created_at,l.assigned_location_id as location_id
    from public.client_leads l
    where l.client_id=client_id_value and (here is null or l.assigned_location_id=any(here))
      and (
        view_value='all'
        or (view_value='open' and l.status not in ('won','lost','spam','archived'))
        or (view_value not in ('all','open') and l.status=view_value)
      )
    order by l.created_at desc,l.id desc
    offset offset_value
    limit limit_value+1
  ) page_row;

  return jsonb_build_object(
    'rows', case when fetched_count>limit_value then rows_value - (fetched_count-1) else rows_value end,
    'has_more', fetched_count>limit_value,
    'next_offset', offset_value+least(fetched_count,limit_value),
    'view', view_value
  );
end;
$$;

-- ---- 6. The main account decides who works where ----
create or replace function public.nxq_check_places(target_client_id uuid, target_role text, target_places uuid[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare wanted uuid[] := array(select distinct x from unnest(target_places) x where x is not null);
begin
  if cardinality(wanted) = 0 then return '[]'::jsonb; end if;
  if target_role = 'products' then raise exception 'Products are the same at every location. Choose the whole business for this role.'; end if;
  if (select count(*) from public.client_locations l where l.client_id = target_client_id and l.status = 'active' and l.id = any (wanted)) <> cardinality(wanted) then raise exception 'One of these locations is not yours or is closed.'; end if;
  return to_jsonb(wanted);
end;
$$;
revoke all on function public.nxq_check_places(uuid, text, uuid[]) from public, anon, authenticated;

create or replace function public.client_team()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  delete from public.client_staff_invites i where i.client_id = c.id and i.expires_at <= now();
  return jsonb_build_object(
    'seats', public.nxq_team_seats(c.id),
    'require_two_step', coalesce((select r.require_two_step from public.client_staff_rules r where r.client_id = c.id), false),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', coalesce(m.display_name, 'Staff'), 'email', u.email, 'role', m.role_key, 'places', m.location_scope, 'status', m.status, 'since', m.created_at,
        'two_step', exists (select 1 from auth.mfa_factors f where f.user_id = m.auth_user_id and f.status::text = 'verified')) order by m.created_at), '[]'::jsonb)
      from public.nxq_enterprise_members m join auth.users u on u.id = m.auth_user_id where m.client_id = c.id and m.status in ('active', 'suspended')),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.display_name, 'email', i.email, 'role', i.role_key, 'places', i.location_scope, 'expires_at', i.expires_at) order by i.created_at), '[]'::jsonb) from public.client_staff_invites i where i.client_id = c.id),
    'activity', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'who', l.who, 'what', l.what, 'about', l.about, 'at', l.created_at) order by l.id desc), '[]'::jsonb)
      from (select * from public.client_staff_activity a where a.client_id = c.id and a.created_at > now() - interval '90 days' order by a.id desc limit 100) l));
end;
$$;

drop function if exists public.client_invite_staff(text, text, text); -- one more detail, so the old one has to go. A page that sends three details still works.
create or replace function public.client_invite_staff(target_email text, target_name text, target_role text, target_places uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype := public.nxq_team_client(); mail text := lower(btrim(coalesce(target_email, ''))); called text := btrim(coalesce(target_name, '')); seats integer; used integer; code text; ends timestamptz := now() + interval '7 days'; scope jsonb;
begin
  seats := public.nxq_team_seats(c.id);
  if seats = 0 then raise exception 'Staff logins are not part of your plan yet.'; end if;
  if c.cancelled_at is not null or c.billing_status::text not in ('active', 'past_due') then raise exception 'Your plan must be active to add staff.'; end if;
  if mail !~ '^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]{2,}$' or length(mail) > 254 then raise exception 'Type a full email address.'; end if;
  if length(called) not between 1 and 80 or called ~ '[<>]' then raise exception 'Type a name of up to 80 characters, without < or >.'; end if;
  if not exists (select 1 from public.client_staff_roles r where r.role_key = target_role) then raise exception 'Choose a role.'; end if;
  scope := public.nxq_check_places(c.id, target_role, target_places);
  if exists (select 1 from public.nxq_enterprise_members m join auth.users u on u.id = m.auth_user_id where m.client_id = c.id and m.status in ('active', 'suspended') and lower(u.email) = mail) then raise exception 'This person is already on your team.'; end if;
  if exists (select 1 from auth.users u where u.id = c.auth_user_id and lower(u.email) = mail) then raise exception 'That is your own login.'; end if;
  delete from public.client_staff_invites i where i.client_id = c.id and (i.expires_at <= now() or i.email = mail);
  select (select count(*) from public.nxq_enterprise_members m where m.client_id = c.id and m.status in ('active', 'suspended')) + (select count(*) from public.client_staff_invites i where i.client_id = c.id) into used;
  if used >= seats then raise exception 'All staff logins of your plan are in use.'; end if;
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.client_staff_invites(client_id, email, display_name, role_key, location_scope, code_hash, expires_at) values (c.id, mail, called, target_role, scope, encode(extensions.digest(code, 'sha256'), 'hex'), ends);
  return jsonb_build_object('code', code, 'expires_at', ends);
end;
$$;

drop function if exists public.client_change_staff(uuid, text, boolean);
create or replace function public.client_change_staff(target_member_id uuid, target_role text DEFAULT NULL::text, target_paused boolean DEFAULT NULL::boolean, target_places uuid[] DEFAULT NULL::uuid[])
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype := public.nxq_team_client(); was public.nxq_enterprise_members%rowtype; scope jsonb;
begin
  if target_role is not null and not exists (select 1 from public.client_staff_roles r where r.role_key = target_role) then raise exception 'Choose a role.'; end if;
  select * into was from public.nxq_enterprise_members m where m.id = target_member_id and m.client_id = c.id and m.status in ('active', 'suspended');
  if was.id is null then raise exception 'This person is not on your team any more.'; end if;
  -- No list means: leave it. A new role is checked against the locations the person has now.
  if target_places is not null then scope := public.nxq_check_places(c.id, coalesce(target_role, was.role_key), target_places);
  else scope := was.location_scope; if target_role = 'products' and scope <> '[]'::jsonb then raise exception 'Products are the same at every location. Choose the whole business first.'; end if; end if;
  update public.nxq_enterprise_members m set role_key = coalesce(target_role, m.role_key), location_scope = scope, status = case when target_paused is null then m.status when target_paused then 'suspended' else 'active' end, updated_at = now()
   where m.id = target_member_id and m.client_id = c.id and m.status in ('active', 'suspended');
  if not found then raise exception 'This person is not on your team any more.'; end if;
  return true;
end;
$$;

create or replace function public.accept_staff_invite(target_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
  insert into public.nxq_enterprise_members(client_id, auth_user_id, role_key, status, display_name, location_scope) values (i.client_id, auth.uid(), i.role_key, 'active', i.display_name, i.location_scope)
  on conflict (client_id, auth_user_id) do update set role_key = excluded.role_key, status = 'active', display_name = excluded.display_name, location_scope = excluded.location_scope, updated_at = now();
  return jsonb_build_object('business_name', c.business_name);
end;
$$;

revoke all on function public.client_invite_staff(text, text, text, uuid[]), public.client_change_staff(uuid, text, boolean, uuid[]) from public, anon;
grant execute on function public.client_invite_staff(text, text, text, uuid[]), public.client_change_staff(uuid, text, boolean, uuid[]) to authenticated;

-- The business's locations, its rules, the people customers can book, and whether locations are used at all. The pages show nothing about locations until they are.
create or replace function public.my_places()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.current_client_id(); r public.client_place_rules%rowtype;
begin
  if c is null then raise exception 'Client workspace not found.'; end if;
  select * into r from public.client_place_rules x where x.client_id = c;
  return jsonb_build_object(
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.display_name) order by l.is_primary desc, l.display_name, l.id), '[]'::jsonb) from public.client_locations l where l.client_id = c and l.status = 'active'),
    'in_use', public.nxq_places_in_use(c),
    'rules', jsonb_build_object('orders', r.orders_to, 'bookings', r.bookings_to, 'leads', r.leads_to),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'location_id', p.location_id) order by p.display_name, p.id), '[]'::jsonb) from public.booking_staff_profiles p where p.client_id = c and p.status = 'active'));
end;
$$;

-- Null everywhere takes a rule away.
create or replace function public.save_my_place_rules(p_orders uuid default null, p_bookings uuid default null, p_leads uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  perform public.nxq_check_places(c.id, 'manager', array[p_orders, p_bookings, p_leads]);
  insert into public.client_place_rules(client_id, orders_to, bookings_to, leads_to) values (c.id, p_orders, p_bookings, p_leads)
  on conflict (client_id) do update set orders_to = excluded.orders_to, bookings_to = excluded.bookings_to, leads_to = excluded.leads_to, updated_at = now();
  return true;
end;
$$;
create or replace function public.place_my_booking_person(p_staff_profile_id uuid, p_location_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c public.clients%rowtype := public.nxq_team_client();
begin
  perform public.nxq_check_places(c.id, 'manager', array[p_location_id]);
  update public.booking_staff_profiles p set location_id = p_location_id where p.id = p_staff_profile_id and p.client_id = c.id;
  if not found then raise exception 'That person was not found.'; end if;
  return true;
end;
$$;

-- Giving one thing to a location, by the main account or by staff who work for the whole business. Null: back to the whole business.
create or replace function public.place_my_order(order_uuid uuid, p_location_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c uuid := public.current_client_id();
begin
  if c is null then raise exception 'Client workspace not found.'; end if;
  perform public.nxq_check_places(c, 'manager', array[p_location_id]);
  update public.commerce_orders o set location_id = p_location_id where o.id = order_uuid and o.client_id = c;
  if not found then raise exception 'That order was not found.'; end if;
  return true;
end;
$$;
create or replace function public.place_my_customer_request(request_id uuid, p_location_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c uuid := public.current_client_id();
begin
  if c is null then raise exception 'Client workspace not found.'; end if;
  perform public.nxq_check_places(c, 'manager', array[p_location_id]);
  update public.commerce_customer_requests r set location_id = p_location_id where r.id = place_my_customer_request.request_id and r.client_id = c;
  if not found then raise exception 'That request was not found.'; end if;
  return true;
end;
$$;
create or replace function public.place_my_booking_request(p_request_id uuid, p_location_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c uuid := public.current_client_id();
begin
  if c is null then raise exception 'Client workspace not found.'; end if;
  perform public.nxq_check_places(c, 'manager', array[p_location_id]);
  update public.booking_appointment_requests q set location_id = p_location_id where q.id = p_request_id and q.client_id = c;
  if not found then raise exception 'That request was not found.'; end if;
  update public.booking_confirmed_appointments a set location_id = p_location_id where a.request_id = p_request_id and a.client_id = c;
  return true;
end;
$$;
create or replace function public.place_my_lead(target_lead_id uuid, p_location_id uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare c uuid := public.current_client_id();
begin
  if c is null then raise exception 'Client workspace not found.'; end if;
  perform public.nxq_check_places(c, 'manager', array[p_location_id]);
  update public.client_leads l set assigned_location_id = p_location_id where l.id = target_lead_id and l.client_id = c;
  if not found then raise exception 'That lead was not found.'; end if;
  return true;
end;
$$;
revoke all on function public.my_places(), public.save_my_place_rules(uuid, uuid, uuid), public.place_my_booking_person(uuid, uuid), public.place_my_order(uuid, uuid), public.place_my_customer_request(uuid, uuid),
  public.place_my_booking_request(uuid, uuid), public.place_my_lead(uuid, uuid) from public, anon;
grant execute on function public.my_places(), public.save_my_place_rules(uuid, uuid, uuid), public.place_my_booking_person(uuid, uuid), public.place_my_order(uuid, uuid), public.place_my_customer_request(uuid, uuid),
  public.place_my_booking_request(uuid, uuid), public.place_my_lead(uuid, uuid) to authenticated;

-- No word about locations: closed for a tied person, so nobody can push work out of or into their own location.
insert into public.client_staff_actions(action, area, level, label) values
  ('place_my_order', 'orders', 'change', 'Gave an order to a location'),
  ('place_my_customer_request', 'orders', 'change', 'Gave a customer request to a location'),
  ('place_my_booking_request', 'bookings', 'change', 'Gave an appointment to a location'),
  ('place_my_lead', 'leads', 'change', 'Gave a lead to a location')
on conflict (action) do update set area = excluded.area, level = excluded.level, label = excluded.label;

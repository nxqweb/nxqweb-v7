-- 312: promoted from draft 25 on 2026-12-15 (owner approved in chat); NOT applied until the guarded staging run. Per-client products ("what did
-- this client buy?") and the Booking gate. Follows decisions G1 and G2 (docs/OWNER_DECISIONS_2026-12.md; G2 = Option A of docs/PRODUCT_GATING_DESIGN.md).
-- Applying it is a gated step (read-only validation first, the confirmation phrase, the owner's Approve click). Test: scripts/sql/local-full-schema/
-- regression/312_client_products_and_booking_gate.test.sql; planted-bug control: scripts/control-client-products.mjs.
--
-- The problem it fixes: Booking was open to every client. The screens sit behind one global switch and the database functions only asked
-- "is this a client with a project?". Nothing recorded which products a client has, and one client could hold only ONE product family and tier.
--
-- What it adds:
--  * client_products: one row per client per product (business, booking, commerce, ...) with a tier and a status. A client can hold several.
--    Deny-by-default (RLS on, no policies, no grants to signed-in users); reads and writes go through the functions below.
--  * The client's main plan (clients.product_family_id / product_tier_id) is mirrored into client_products automatically (source 'plan'),
--    including after an approved plan change. Products the owner adds by hand (source 'owner') are never overwritten by that mirror.
--  * client_has_product(client, product): the one yes/no check every product gate uses.
--  * list_my_products(): what the signed-in client has (the portal shows or hides cards with it).
--  * owner_set_client_product(...) / owner_list_client_products(...): the owner adds, pauses or cancels a product for a client.
--  * The Booking gate, in the two helpers every booking function already goes through, so no big function is copied:
--      - nxq_my_booking_workspace(): every owner booking function (setup, services, hours, requests, appointments) now refuses without Booking;
--      - nxq_booking_client_ok(): the public page, free times, busy times, the request form and "turn my page on" now refuse without Booking,
--        so pausing or cancelling a client's Booking closes their public page at once (no deploy, no trigger).
--    get_my_booking_setup() answers { available: false } instead of an error, so the screen can say "Booking is not part of your plan".
--
-- Kept working: every client that already has a booking page (staging test clients, decision G1) gets an owner-added Booking row, so nothing
-- they set up disappears. Every other client loses access to Booking until the owner adds it.
--
-- Not in this draft (each its own step): Commerce, Members and the receptionist checks (Members already needs a store; the receptionist is hidden),
-- prices and billing per product (spending hold, decision A1), and the public wording for buying a second product.

create table if not exists public.client_products (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  product_family_slug text not null references public.product_families(slug) on update cascade,
  tier_key text not null default 'starter' check (tier_key in ('starter', 'growth', 'intelligence', 'enterprise')),
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  source text not null default 'owner' check (source in ('plan', 'owner')),
  note text check (note is null or (length(note) <= 300 and note !~ '[<>]')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, product_family_slug)
);
create index if not exists client_products_family_status_idx on public.client_products(product_family_slug, status);
alter table public.client_products enable row level security;
revoke all on table public.client_products from public, anon, authenticated;
grant select, insert, update, delete on table public.client_products to service_role;
comment on table public.client_products is 'Which products each client has (one row per client per product family). Deny-by-default; use client_has_product(), list_my_products() and the owner functions.';

-- The one yes/no check. Only the product row; callers add their own client-status rules (booking keeps nxq_booking_client_ok's).
create or replace function public.client_has_product(target_client_id uuid, family_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.client_products cp
    where cp.client_id = target_client_id and cp.product_family_slug = family_slug and cp.status = 'active'
  )
$$;
revoke all on function public.client_has_product(uuid, text) from public, anon, authenticated;
grant execute on function public.client_has_product(uuid, text) to service_role;

-- Mirror the main plan into client_products.
create or replace function public.nxq_sync_client_main_product()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_slug text;
  old_slug text;
  new_tier text;
begin
  if new.product_family_id is not null then
    select slug into new_slug from public.product_families where id = new.product_family_id;
    select tier_key into new_tier from public.product_family_tiers where id = new.product_tier_id;
    if new_slug is not null then
      insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
      values (new.id, new_slug, coalesce(new_tier, 'starter'), 'active', 'plan')
      on conflict (client_id, product_family_slug) do update
        set tier_key = excluded.tier_key, status = 'active', updated_at = now()
        where public.client_products.source = 'plan';
    end if;
  end if;
  -- A plan change from one product to another ends the old main product (unless the owner manages that row by hand).
  if tg_op = 'UPDATE' and old.product_family_id is not null and old.product_family_id is distinct from new.product_family_id then
    select slug into old_slug from public.product_families where id = old.product_family_id;
    update public.client_products set status = 'cancelled', updated_at = now()
    where client_id = new.id and product_family_slug = old_slug and source = 'plan' and status <> 'cancelled';
  end if;
  return new;
end;
$$;
revoke all on function public.nxq_sync_client_main_product() from public, anon, authenticated;
drop trigger if exists clients_sync_main_product on public.clients;
create trigger clients_sync_main_product
after insert or update of product_family_id, product_tier_id on public.clients
for each row execute function public.nxq_sync_client_main_product();

-- Backfill: every client's current main product, then Booking for every client that already has a booking page (decision G1).
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, pf.slug, coalesce(pft.tier_key, 'starter'), 'active', 'plan'
from public.clients c
join public.product_families pf on pf.id = c.product_family_id
left join public.product_family_tiers pft on pft.id = c.product_tier_id
on conflict (client_id, product_family_slug) do nothing;

insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
select distinct w.client_id, 'booking', 'starter', 'active', 'owner', 'Kept on when the product gate arrived: this client already had a booking page.'
from public.booking_workspaces w
where exists (select 1 from public.product_families where slug = 'booking')
on conflict (client_id, product_family_slug) do nothing;

-- What the signed-in client has. usable = the product is active AND the account is in good standing.
create or replace function public.list_my_products()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare client_uuid uuid := public.current_client_id();
begin
  if client_uuid is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'product', cp.product_family_slug,
      'name', pf.name,
      'tier', cp.tier_key,
      'status', cp.status,
      'usable', cp.status = 'active' and c.status::text in ('approved', 'active', 'overdue') and c.paused_at is null and c.cancelled_at is null
    ) order by pf.sort_order, cp.product_family_slug)
    from public.client_products cp
    join public.product_families pf on pf.slug = cp.product_family_slug
    join public.clients c on c.id = cp.client_id
    where cp.client_id = client_uuid and cp.status <> 'cancelled'
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_my_products() from public, anon;
grant execute on function public.list_my_products() to authenticated;

-- Owner: add, change, pause or cancel one product for one client.
create or replace function public.owner_set_client_product(target_client_id uuid, family_slug text, tier_value text, status_value text, note_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare row_value public.client_products%rowtype;
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  if not exists (select 1 from public.clients where id = target_client_id) then raise exception 'Client not found.'; end if;
  if not exists (select 1 from public.product_families where slug = family_slug) then raise exception 'Unknown product.'; end if;
  if tier_value not in ('starter', 'growth', 'intelligence', 'enterprise') then raise exception 'Unknown tier.'; end if;
  if status_value not in ('active', 'paused', 'cancelled') then raise exception 'Status must be active, paused or cancelled.'; end if;
  if note_value is not null and (length(note_value) > 300 or note_value ~ '[<>]') then raise exception 'Keep the note under 300 characters, without < or >.'; end if;
  insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
  values (target_client_id, family_slug, tier_value, status_value, 'owner', nullif(btrim(coalesce(note_value, '')), ''))
  on conflict (client_id, product_family_slug) do update
    set tier_key = excluded.tier_key, status = excluded.status, source = 'owner', note = excluded.note, updated_at = now()
  returning * into row_value;
  return jsonb_build_object('client_id', row_value.client_id, 'product', row_value.product_family_slug, 'tier', row_value.tier_key, 'status', row_value.status, 'source', row_value.source);
end;
$$;
revoke all on function public.owner_set_client_product(uuid, text, text, text, text) from public, anon;
grant execute on function public.owner_set_client_product(uuid, text, text, text, text) to authenticated;

create or replace function public.owner_list_client_products(target_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('product', product_family_slug, 'tier', tier_key, 'status', status, 'source', source, 'note', note, 'updated_at', updated_at) order by product_family_slug)
    from public.client_products where client_id = target_client_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.owner_list_client_products(uuid) from public, anon;
grant execute on function public.owner_list_client_products(uuid) to authenticated;

-- The Booking gate, owner side: every owner booking function goes through this helper (migrations 283, 308, 311).
create or replace function public.nxq_my_booking_workspace()
returns public.booking_workspaces
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  workspace public.booking_workspaces%rowtype;
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  if not public.client_has_product(client_uuid, 'booking') then raise exception 'Booking is not available for your account right now. Please contact us.'; end if;
  select * into workspace from public.booking_workspaces where client_id = client_uuid;
  return workspace;
end;
$$;
revoke all on function public.nxq_my_booking_workspace() from public, anon, authenticated;

-- The Booking gate, public side: the page, free times, busy times, the request form and "turn my page on" all go through this (283, 285, 308, 309, 311).
-- Same rules as migration 285, plus the product.
create or replace function public.nxq_booking_client_ok(client_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clients c
    where c.id = client_uuid and c.status::text in ('approved', 'active', 'overdue')
      and coalesce(c.billing_status::text, '') not in ('frozen', 'cancelled')
      and c.paused_at is null and c.cancelled_at is null
  ) and public.client_has_product(client_uuid, 'booking')
$$;
revoke all on function public.nxq_booking_client_ok(uuid) from public, anon, authenticated;

-- The setup read answers "not part of your plan" instead of an error, so the screen can say so plainly.
create or replace function public.get_my_booking_setup()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  workspace public.booking_workspaces%rowtype;
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  if not public.client_has_product(client_uuid, 'booking') then return jsonb_build_object('has_workspace', false, 'available', false); end if;
  workspace := public.nxq_my_booking_workspace();
  if workspace.id is null then return jsonb_build_object('has_workspace', false, 'available', true); end if;
  return public.nxq_booking_setup_json(workspace.id) || jsonb_build_object('available', true);
end;
$$;
revoke all on function public.get_my_booking_setup() from public, anon;
grant execute on function public.get_my_booking_setup() to authenticated;

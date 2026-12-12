-- 307: promoted from draft 20 on 2026-12-11 (owner approved in chat); NOT applied until the guarded staging run; nothing calls it until the later wiring change: shop locations, spots and per-location stock (design: docs/W3_STOCK_AND_SPOTS_DESIGN.md, plan W3).
-- Purely ADDITIVE: four new tables and a few functions. It does NOT change commerce_product_variants.inventory_quantity, any existing order function or any existing policy.
-- Wiring a SALE to take stock from a location is a SEPARATE, later, gated change to the existing order path (migration 292 idempotency pattern); this draft only gives it the tables and the one safe function to call.
-- Spots have a PUBLIC label (shown to shoppers, e.g. "Aisle 7") and a PRIVATE label (storage place, never shown): shoppers can reach only commerce_public_availability(), which never returns the private label or a quantity.
-- Writes go through functions only (clients get SELECT on their own rows, nothing else), every change is logged, stock can never go below zero, and the same idempotency key never applies twice.

create table if not exists public.commerce_locations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  storefront_id uuid not null references public.commerce_storefronts(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  address_line text check (address_line is null or length(address_line) <= 200),
  city text check (city is null or length(city) <= 100),
  region text check (region is null or length(region) <= 100),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  timezone text not null default 'America/Los_Angeles' check (length(timezone) between 1 and 64),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists commerce_locations_name_unique on public.commerce_locations (storefront_id, lower(btrim(name)));

create table if not exists public.commerce_spots (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  location_id uuid not null references public.commerce_locations(id) on delete cascade,
  kind text not null default 'other' check (kind in ('aisle','shelf','counter','storage','other')),
  public_label text check (public_label is null or length(btrim(public_label)) between 1 and 80),
  private_label text check (private_label is null or length(btrim(private_label)) between 1 and 120),
  created_at timestamptz not null default now(),
  check (public_label is not null or private_label is not null)
);

create table if not exists public.commerce_location_stock (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  location_id uuid not null references public.commerce_locations(id) on delete cascade,
  variant_id uuid not null references public.commerce_product_variants(id) on delete cascade,
  spot_id uuid references public.commerce_spots(id) on delete set null,
  quantity integer not null default 0 check (quantity >= 0),
  reserved_quantity integer not null default 0 check (reserved_quantity >= 0),
  low_threshold integer not null default 0 check (low_threshold >= 0),
  updated_at timestamptz not null default now(),
  unique (location_id, variant_id),
  check (reserved_quantity <= quantity)
);

create table if not exists public.commerce_location_stock_movements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  location_id uuid not null references public.commerce_locations(id) on delete cascade,
  variant_id uuid not null references public.commerce_product_variants(id) on delete cascade,
  delta integer not null,
  reserved_delta integer not null default 0,
  quantity_after integer not null check (quantity_after >= 0),
  reserved_after integer not null default 0 check (reserved_after >= 0),
  reason text not null check (reason in ('received','count','damaged','theft','correction','sale','return','reserve','release','transfer_out','transfer_in')),
  note text check (note is null or length(note) <= 500),
  order_id uuid,
  idempotency_key text check (idempotency_key is null or length(idempotency_key) between 8 and 120),
  actor_user_id uuid,
  created_at timestamptz not null default now(),
  check (delta <> 0 or reserved_delta <> 0)
);
create unique index if not exists commerce_location_stock_movements_key on public.commerce_location_stock_movements (client_id, idempotency_key) where idempotency_key is not null;
create index if not exists commerce_location_stock_movements_lookup on public.commerce_location_stock_movements (location_id, variant_id, created_at desc);

alter table public.commerce_locations enable row level security;
alter table public.commerce_spots enable row level security;
alter table public.commerce_location_stock enable row level security;
alter table public.commerce_location_stock_movements enable row level security;
revoke all on public.commerce_locations, public.commerce_spots, public.commerce_location_stock, public.commerce_location_stock_movements from public, anon, authenticated;
grant select on public.commerce_locations, public.commerce_spots, public.commerce_location_stock, public.commerce_location_stock_movements to authenticated;

create policy commerce_locations_own_or_owner_read on public.commerce_locations for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());
create policy commerce_spots_own_or_owner_read on public.commerce_spots for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());
create policy commerce_location_stock_own_or_owner_read on public.commerce_location_stock for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());
create policy commerce_location_stock_movements_own_or_owner_read on public.commerce_location_stock_movements for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());

-- Add or change a location's stock by a signed amount. Reasons: received (must add), damaged and theft (must remove), count and correction (either), sale and return are reserved for the future order path.
-- Idempotent: the same key returns the first result and changes nothing. Refuses to go below zero. Only the location's own client may call it.
create or replace function public.commerce_location_adjust_stock(p_location_id uuid, p_variant_id uuid, p_delta integer, p_reason text, p_note text default null, p_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  loc public.commerce_locations%rowtype;
  stock public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
  after_qty integer;
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if p_delta is null or p_delta = 0 then raise exception 'The change must not be zero.'; end if;
  if p_reason not in ('received','count','damaged','theft','correction') then raise exception 'That reason is not allowed here.'; end if;
  if p_reason = 'received' and p_delta < 0 then raise exception 'Received stock must add.'; end if;
  if p_reason in ('damaged','theft') and p_delta > 0 then raise exception 'Damaged or stolen stock must remove.'; end if;
  if p_note is not null and length(p_note) > 500 then raise exception 'The note is too long.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id and client_id = me and is_active;
  if not found then raise exception 'That location was not found.'; end if;
  if not exists (select 1 from public.commerce_product_variants v where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;
  if p_key is not null then
    select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key;
    if found then return jsonb_build_object('quantity_after', prior.quantity_after, 'repeated', true); end if;
  end if;
  insert into public.commerce_location_stock (client_id, location_id, variant_id, quantity) values (me, p_location_id, p_variant_id, 0) on conflict (location_id, variant_id) do nothing;
  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;
  after_qty := stock.quantity + p_delta;
  if after_qty < 0 then raise exception 'Stock cannot go below zero.'; end if;
  if after_qty < stock.reserved_quantity then raise exception 'Stock cannot go below what is already reserved.'; end if;
  update public.commerce_location_stock set quantity = after_qty, updated_at = now() where id = stock.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, quantity_after, reserved_after, reason, note, idempotency_key, actor_user_id)
    values (me, p_location_id, p_variant_id, p_delta, after_qty, stock.reserved_quantity, p_reason, nullif(btrim(coalesce(p_note, '')), ''), p_key, auth.uid());
  return jsonb_build_object('quantity_after', after_qty, 'repeated', false);
end;
$$;

-- A physical count: sets the quantity to what was counted and logs the difference (nothing is logged when the count matches).
create or replace function public.commerce_location_count_stock(p_location_id uuid, p_variant_id uuid, p_counted integer, p_note text default null, p_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  current_qty integer;
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'The counted amount must be zero or more.'; end if;
  if not exists (select 1 from public.commerce_locations l where l.id = p_location_id and l.client_id = me and l.is_active) then raise exception 'That location was not found.'; end if;
  select coalesce((select s.quantity from public.commerce_location_stock s where s.location_id = p_location_id and s.variant_id = p_variant_id), 0) into current_qty;
  if p_counted = current_qty then return jsonb_build_object('quantity_after', current_qty, 'repeated', false, 'changed', false); end if;
  return public.commerce_location_adjust_stock(p_location_id, p_variant_id, p_counted - current_qty, 'count', p_note, p_key) || jsonb_build_object('changed', true);
end;
$$;

-- What shoppers may see: for a LIVE storefront, each active location's name and city, whether each product is in stock there, and the PUBLIC label only. No quantities, no private labels.
create or replace function public.commerce_public_availability(p_store_slug text, p_variant_id uuid)
returns table (location_name text, city text, availability text, public_label text)
language sql
security definer
stable
set search_path = public
as $$
  select l.name, l.city,
         case when s.quantity is null or s.quantity - s.reserved_quantity <= 0 then 'out' when s.quantity - s.reserved_quantity <= s.low_threshold then 'low' else 'in_stock' end,
         sp.public_label
  from public.commerce_storefronts f
  join public.commerce_locations l on l.storefront_id = f.id and l.is_active
  join public.commerce_product_variants v on v.id = p_variant_id and v.storefront_id = f.id and v.is_active
  left join public.commerce_location_stock s on s.location_id = l.id and s.variant_id = v.id
  left join public.commerce_spots sp on sp.id = s.spot_id
  where f.store_slug = p_store_slug and f.status = 'active'
  order by l.name;
$$;

-- The client's own low-stock list (quantity at or under the threshold you set), for the daily summary and the reorder list.
create or replace function public.commerce_location_low_stock()
returns table (location_id uuid, location_name text, variant_id uuid, quantity integer, available_quantity integer, low_threshold integer)
language sql
security definer
stable
set search_path = public
as $$
  select l.id, l.name, s.variant_id, s.quantity, s.quantity - s.reserved_quantity, s.low_threshold
  from public.commerce_location_stock s
  join public.commerce_locations l on l.id = s.location_id and l.is_active
  where s.client_id = public.current_client_id() and s.low_threshold > 0 and s.quantity - s.reserved_quantity <= s.low_threshold
  order by l.name, s.quantity - s.reserved_quantity;
$$;

revoke all on function public.commerce_location_adjust_stock(uuid, uuid, integer, text, text, text) from public, anon;
revoke all on function public.commerce_location_count_stock(uuid, uuid, integer, text, text) from public, anon;
revoke all on function public.commerce_location_low_stock() from public, anon;
grant execute on function public.commerce_location_adjust_stock(uuid, uuid, integer, text, text, text) to authenticated;
grant execute on function public.commerce_location_count_stock(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.commerce_location_low_stock() to authenticated;
revoke all on function public.commerce_public_availability(text, uuid) from public;
grant execute on function public.commerce_public_availability(text, uuid) to anon, authenticated;

-- Move stock from one of the client's own locations to another (for example from the back room to the shop floor). Client-callable.
-- Two log rows in ONE step (transfer_out at the source, transfer_in at the destination), so the total across locations never changes and nothing is lost between them.
-- Only FREE stock can move: units reserved for orders stay where they are. Both locations must be the client's own and active, the product must be theirs, and the key is required.
-- The same key twice changes nothing and returns the first result. The two stock rows are locked in a fixed order (by location id) so two opposite transfers cannot deadlock.
create or replace function public.commerce_location_transfer_stock(p_from_location_id uuid, p_to_location_id uuid, p_variant_id uuid, p_qty integer, p_note text default null, p_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  src_loc public.commerce_locations%rowtype;
  dst_loc public.commerce_locations%rowtype;
  src public.commerce_location_stock%rowtype;
  dst public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'The amount to move must be more than zero.'; end if;
  if p_key is null or length(p_key) not between 8 and 100 then raise exception 'A key of 8 to 100 characters is required.'; end if;
  if p_from_location_id = p_to_location_id then raise exception 'Choose two different locations.'; end if;
  if clean_note is not null and length(clean_note) > 500 then raise exception 'The note is too long.'; end if;
  select * into src_loc from public.commerce_locations where id = p_from_location_id and client_id = me and is_active;
  if not found then raise exception 'That location was not found.'; end if;
  select * into dst_loc from public.commerce_locations where id = p_to_location_id and client_id = me and is_active;
  if not found then raise exception 'That location was not found.'; end if;
  if not exists (select 1 from public.commerce_product_variants v where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;
  select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key || ':out';
  if found then
    return jsonb_build_object('from_after', prior.quantity_after, 'to_after', (select m.quantity_after from public.commerce_location_stock_movements m where m.client_id = me and m.idempotency_key = p_key || ':in'), 'repeated', true);
  end if;
  insert into public.commerce_location_stock (client_id, location_id, variant_id, quantity) values (me, p_to_location_id, p_variant_id, 0) on conflict (location_id, variant_id) do nothing;
  perform 1 from public.commerce_location_stock where variant_id = p_variant_id and location_id in (p_from_location_id, p_to_location_id) order by location_id for update;
  select * into src from public.commerce_location_stock where location_id = p_from_location_id and variant_id = p_variant_id;
  select * into dst from public.commerce_location_stock where location_id = p_to_location_id and variant_id = p_variant_id;
  if src.id is null or p_qty > src.quantity - src.reserved_quantity then raise exception 'Not enough free stock to move.'; end if;
  update public.commerce_location_stock set quantity = quantity - p_qty, updated_at = now() where id = src.id;
  update public.commerce_location_stock set quantity = quantity + p_qty, updated_at = now() where id = dst.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, quantity_after, reserved_after, reason, note, idempotency_key, actor_user_id)
    values (me, p_from_location_id, p_variant_id, -p_qty, src.quantity - p_qty, src.reserved_quantity, 'transfer_out', clean_note, p_key || ':out', auth.uid());
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, quantity_after, reserved_after, reason, note, idempotency_key, actor_user_id)
    values (me, p_to_location_id, p_variant_id, p_qty, dst.quantity + p_qty, dst.reserved_quantity, 'transfer_in', clean_note, p_key || ':in', auth.uid());
  return jsonb_build_object('from_after', src.quantity - p_qty, 'to_after', dst.quantity + p_qty, 'repeated', false);
end;
$$;

-- ORDER PATH ONLY (not callable by clients, shoppers or anon): hold stock for an order that is placed but not yet picked up, and give it back if the order is cancelled.
-- Reserving never changes the on-hand quantity; it lowers what shoppers can still buy (quantity minus reserved). A reservation can never exceed what is available, and a release can never exceed what is reserved.
-- Same idempotency key twice returns the first result. Turning a reservation into a real sale (consume) and taking a return back are the two functions just below.
create or replace function public.commerce_location_reserve_stock(p_location_id uuid, p_variant_id uuid, p_qty integer, p_order_id uuid, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  loc public.commerce_locations%rowtype;
  stock public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'The amount to reserve must be more than zero.'; end if;
  if p_key is null then raise exception 'An idempotency key is required.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id and is_active;
  if not found then raise exception 'That location was not found.'; end if;
  select * into prior from public.commerce_location_stock_movements where client_id = loc.client_id and idempotency_key = p_key;
  if found then return jsonb_build_object('reserved_after', prior.reserved_after, 'repeated', true); end if;
  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;
  if not found then raise exception 'Not enough stock to reserve.'; end if;
  if p_qty > stock.quantity - stock.reserved_quantity then raise exception 'Not enough stock to reserve.'; end if;
  update public.commerce_location_stock set reserved_quantity = reserved_quantity + p_qty, updated_at = now() where id = stock.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, reserved_delta, quantity_after, reserved_after, reason, order_id, idempotency_key)
    values (loc.client_id, p_location_id, p_variant_id, 0, p_qty, stock.quantity, stock.reserved_quantity + p_qty, 'reserve', p_order_id, p_key);
  return jsonb_build_object('reserved_after', stock.reserved_quantity + p_qty, 'repeated', false);
end;
$$;

create or replace function public.commerce_location_release_stock(p_location_id uuid, p_variant_id uuid, p_qty integer, p_order_id uuid, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  loc public.commerce_locations%rowtype;
  stock public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'The amount to release must be more than zero.'; end if;
  if p_key is null then raise exception 'An idempotency key is required.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id;
  if not found then raise exception 'That location was not found.'; end if;
  select * into prior from public.commerce_location_stock_movements where client_id = loc.client_id and idempotency_key = p_key;
  if found then return jsonb_build_object('reserved_after', prior.reserved_after, 'repeated', true); end if;
  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;
  if not found or p_qty > stock.reserved_quantity then raise exception 'Cannot release more than is reserved.'; end if;
  update public.commerce_location_stock set reserved_quantity = reserved_quantity - p_qty, updated_at = now() where id = stock.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, reserved_delta, quantity_after, reserved_after, reason, order_id, idempotency_key)
    values (loc.client_id, p_location_id, p_variant_id, 0, -p_qty, stock.quantity, stock.reserved_quantity - p_qty, 'release', p_order_id, p_key);
  return jsonb_build_object('reserved_after', stock.reserved_quantity - p_qty, 'repeated', false);
end;
$$;

-- ORDER PATH ONLY: turn a reservation into a real sale (the item leaves the shelf), and take a return back in.
-- A sale can only use stock that was reserved first, lowers on-hand and reserved together, and never goes below zero. Same key twice returns the first result.
-- A return must name the order it came from and can never exceed what that order sold at that location (minus what was already returned). Returns add to on-hand only; the buyer's money is a separate flow.
create or replace function public.commerce_location_consume_stock(p_location_id uuid, p_variant_id uuid, p_qty integer, p_order_id uuid, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  loc public.commerce_locations%rowtype;
  stock public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'The amount to sell must be more than zero.'; end if;
  if p_key is null then raise exception 'An idempotency key is required.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id;
  if not found then raise exception 'That location was not found.'; end if;
  select * into prior from public.commerce_location_stock_movements where client_id = loc.client_id and idempotency_key = p_key;
  if found then return jsonb_build_object('quantity_after', prior.quantity_after, 'reserved_after', prior.reserved_after, 'repeated', true); end if;
  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;
  if not found or p_qty > stock.reserved_quantity then raise exception 'Cannot sell more than is reserved.'; end if;
  update public.commerce_location_stock set quantity = quantity - p_qty, reserved_quantity = reserved_quantity - p_qty, updated_at = now() where id = stock.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, reserved_delta, quantity_after, reserved_after, reason, order_id, idempotency_key)
    values (loc.client_id, p_location_id, p_variant_id, -p_qty, -p_qty, stock.quantity - p_qty, stock.reserved_quantity - p_qty, 'sale', p_order_id, p_key);
  return jsonb_build_object('quantity_after', stock.quantity - p_qty, 'reserved_after', stock.reserved_quantity - p_qty, 'repeated', false);
end;
$$;

create or replace function public.commerce_location_return_stock_core(p_location_id uuid, p_variant_id uuid, p_qty integer, p_order_id uuid, p_key text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  loc public.commerce_locations%rowtype;
  stock public.commerce_location_stock%rowtype;
  prior public.commerce_location_stock_movements%rowtype;
  sold_open integer;
begin
  if p_qty is null or p_qty <= 0 then raise exception 'The amount to return must be more than zero.'; end if;
  if p_key is null then raise exception 'An idempotency key is required.'; end if;
  if p_order_id is null then raise exception 'A return must name the order it came from.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id;
  if not found then raise exception 'That location was not found.'; end if;
  select * into prior from public.commerce_location_stock_movements where client_id = loc.client_id and idempotency_key = p_key;
  if found then return jsonb_build_object('quantity_after', prior.quantity_after, 'repeated', true); end if;
  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;
  if not found then raise exception 'Cannot return more than was sold for that order.'; end if;
  select coalesce(sum(-delta) filter (where reason = 'sale'), 0) - coalesce(sum(delta) filter (where reason = 'return'), 0) into sold_open
  from public.commerce_location_stock_movements where location_id = p_location_id and variant_id = p_variant_id and order_id = p_order_id;
  if p_qty > sold_open then raise exception 'Cannot return more than was sold for that order.'; end if;
  update public.commerce_location_stock set quantity = quantity + p_qty, updated_at = now() where id = stock.id;
  insert into public.commerce_location_stock_movements (client_id, location_id, variant_id, delta, reserved_delta, quantity_after, reserved_after, reason, order_id, idempotency_key, note)
    values (loc.client_id, p_location_id, p_variant_id, p_qty, 0, stock.quantity + p_qty, stock.reserved_quantity, 'return', p_order_id, p_key, p_note);
  return jsonb_build_object('quantity_after', stock.quantity + p_qty, 'repeated', false);
end;
$$;

create or replace function public.commerce_location_return_stock(p_location_id uuid, p_variant_id uuid, p_qty integer, p_order_id uuid, p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  return public.commerce_location_return_stock_core(p_location_id, p_variant_id, p_qty, p_order_id, p_key, null);
end;
$$;

-- OWNER ACTION "return to stock" (owner decision S2, 2026-12-11: refunds never restock automatically; the owner does it on purpose). Client-callable.
-- The order must be the client's own and already delivered or refunded, the location must be the client's own (one store per client today; if a client can ever have several stores, add a same-store check here), and the item can only come back up to what that order sold at that location (minus earlier returns).
-- Same key twice returns the first result. The shared checks live in the internal core function, which nobody can call directly.
create or replace function public.commerce_owner_return_to_stock(p_order_id uuid, p_location_id uuid, p_variant_id uuid, p_qty integer, p_note text default null, p_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_client_id();
  ord public.commerce_orders%rowtype;
  loc public.commerce_locations%rowtype;
  clean_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.role() <> 'authenticated' or me is null then raise exception 'Client access required.'; end if;
  if p_key is null or length(p_key) not between 8 and 120 then raise exception 'A key of 8 to 120 characters is required.'; end if;
  if clean_note is not null and length(clean_note) > 500 then raise exception 'The note is too long.'; end if;
  select * into ord from public.commerce_orders where id = p_order_id and client_id = me;
  if not found then raise exception 'That order was not found.'; end if;
  select * into loc from public.commerce_locations where id = p_location_id and client_id = me;
  if not found then raise exception 'That location was not found.'; end if;
  if ord.fulfillment_stage not in ('delivered', 'refunded') then raise exception 'Only a delivered or refunded order can be returned to stock.'; end if;
  return public.commerce_location_return_stock_core(p_location_id, p_variant_id, p_qty, p_order_id, p_key, clean_note);
end;
$$;

revoke all on function public.commerce_location_reserve_stock(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.commerce_location_release_stock(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.commerce_location_reserve_stock(uuid, uuid, integer, uuid, text) to service_role;
grant execute on function public.commerce_location_release_stock(uuid, uuid, integer, uuid, text) to service_role;
revoke all on function public.commerce_location_consume_stock(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.commerce_location_return_stock(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.commerce_location_consume_stock(uuid, uuid, integer, uuid, text) to service_role;
grant execute on function public.commerce_location_return_stock(uuid, uuid, integer, uuid, text) to service_role;
revoke all on function public.commerce_location_transfer_stock(uuid, uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.commerce_location_transfer_stock(uuid, uuid, uuid, integer, text, text) to authenticated;
revoke all on function public.commerce_location_return_stock_core(uuid, uuid, integer, uuid, text, text) from public, anon, authenticated;
revoke all on function public.commerce_owner_return_to_stock(uuid, uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.commerce_owner_return_to_stock(uuid, uuid, uuid, integer, text, text) to authenticated;

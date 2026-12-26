-- Migration 325 (promoted from draft 42 on 2026-12-21, owner chose Option A on the decision card): shoppers pay by card, straight into the store's OWN Stripe account (owner decision D4, 2026-12-21).
--
-- Pairs with the draft functions in docs/drafts/functions/store-card-payments. Nothing in this file talks to Stripe and no key or card number is ever stored.
-- It records which Stripe account belongs to which client, prices the order, holds the stock, and accepts "paid" or "refunded" only from the server functions.
--
-- Rules the database keeps, whatever a page or a function does:
--  * The amount is worked out here from the store's own prices and shipping rule. Nothing the shopper's page sends can change it.
--  * A card order becomes paid only when the server reports a payment that matches the store's Stripe account, the exact amount and the currency.
--    A payment that does not match is flagged for a person and the order is NOT marked paid.
--  * Nobody can mark a card order paid or refunded by hand, send it unpaid, or cancel it while the money is still with the store.
--  * Money that arrives after the hold ended is kept: the order opens again, and the store is told when an item sold out in the meantime.
--  * A Stripe TEST account can only ever make test orders (is_test), so a practice card can never look like a real sale.
--  * Everything here is server only (service_role). Shoppers and clients reach it through the functions, which check them first.
--
-- What changes for existing stores: nothing until a client connects Stripe. Three existing functions are replaced with the same text plus one field or check:
--   get_my_stripe_ready_storefront_settings     also says how card checkout stands for this store
--   get_public_stripe_ready_commerce_storefront also says whether the page may offer "Pay by card"
--   save_my_stripe_ready_storefront_settings    a connected Stripe account counts as a way to be paid when opening the store
-- One trigger is added on commerce_orders; it looks only at card orders. Payment links and hand-confirmed orders work exactly as before.
-- Undo: run the three function texts of migration 227 again, then drop the trigger, the functions and the two tables below (only while no card order exists).

-- ---------------------------------------------------------------------------------------------------------------------------- tables
create table if not exists public.store_payment_accounts (
  client_id uuid primary key references public.clients(id) on delete cascade,
  provider_account_id text not null unique check (provider_account_id ~ '^acct_[A-Za-z0-9]{4,120}$'),
  livemode boolean not null,
  status text not null default 'onboarding' check (status in ('onboarding', 'ready', 'restricted', 'disconnected')),
  card_checkout_on boolean not null default true,
  status_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.store_payment_accounts is 'Which Stripe account a client connected for store card payments. An account id is not a secret; no key is ever stored here.';

create table if not exists public.store_card_payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  storefront_id uuid not null references public.commerce_storefronts(id) on delete cascade,
  order_id uuid not null unique references public.commerce_orders(id) on delete cascade,
  provider_account_id text not null,
  livemode boolean not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'creating' check (status in ('creating', 'open', 'paid', 'expired', 'cancelled', 'failed')),
  session_id text unique,
  payment_intent_id text,
  refunded_minor bigint not null default 0 check (refunded_minor >= 0),
  needs_attention text check (needs_attention is null or length(needs_attention) <= 60),
  session_expires_at timestamptz not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists store_card_payments_intent_uidx on public.store_card_payments (provider_account_id, payment_intent_id) where payment_intent_id is not null;
create index if not exists store_card_payments_client_idx on public.store_card_payments (client_id, created_at desc);
create index if not exists store_card_payments_storefront_idx on public.store_card_payments (storefront_id);

alter table public.store_payment_accounts enable row level security;
alter table public.store_card_payments enable row level security;
revoke all on table public.store_payment_accounts, public.store_card_payments from public, anon, authenticated;
grant select, insert, update, delete on public.store_payment_accounts, public.store_card_payments to service_role;

-- ---------------------------------------------------------------------------------------------------------------------------- small helpers
-- Stripe counts in the smallest unit of a currency: cents for dollars, whole yen for yen. Currencies with three decimals are refused, not guessed.
create or replace function public.store_card_minor_units(amount_value numeric, currency_value text)
returns bigint
language sql
immutable
set search_path = public
as $$
  select case
    when upper(currency_value) in ('BHD','IQD','JOD','KWD','LYD','OMR','TND') then null
    when upper(currency_value) in ('BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF')
      then case when amount_value = trunc(amount_value) then amount_value::bigint else null end
    else round(amount_value * 100)::bigint
  end
$$;

-- What the store page and the portal may know. 'live' takes real money, 'test' only makes test orders, 'off' offers no card button.
create or replace function public.store_card_checkout_mode(client_uuid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select case when a.status = 'ready' and a.card_checkout_on and not coalesce(c.qa_only, false)
                then case when a.livemode then 'live' else 'test' end else 'off' end
    from public.store_payment_accounts a join public.clients c on c.id = a.client_id
    where a.client_id = client_uuid
  ), 'off')
$$;

create or replace function public.store_card_notify(client_uuid uuid, order_uuid uuid, template_value text, subject_value text, body_value text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
  values (client_uuid, 'in_app', 'client', template_value, subject_value, body_value, 'high', jsonb_build_object('order_id', order_uuid));
exception when others then
  null; -- a message that fails must never undo a payment record
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- the client's Stripe account
create or replace function public.store_card_account(client_uuid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'client_id', c.id, 'qa_only', coalesce(c.qa_only, false), 'client_status', c.status::text,
    'store_name', s.store_name, 'currency', coalesce(s.currency_code, 'USD'),
    'account_id', a.provider_account_id, 'livemode', a.livemode, 'status', coalesce(a.status, 'none'), 'card_checkout_on', coalesce(a.card_checkout_on, false)
  )
  from public.clients c
  left join public.commerce_storefronts s on s.client_id = c.id
  left join public.store_payment_accounts a on a.client_id = c.id
  where c.id = client_uuid
$$;

-- Keeps the first account when two requests race. A test account is replaced when the platform moves to real payments (never the other way round),
-- and a disconnected account can be replaced by a new one.
create or replace function public.store_card_account_save(client_uuid uuid, account_value text, livemode_value boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.clients where id = client_uuid and coalesce(qa_only, false)) then
    raise exception 'Billing artifacts are forbidden for QA-only clients.';
  end if;
  insert into public.store_payment_accounts (client_id, provider_account_id, livemode) values (client_uuid, account_value, livemode_value)
  on conflict (client_id) do update
    set provider_account_id = excluded.provider_account_id, livemode = excluded.livemode, status = 'onboarding', status_checked_at = null, updated_at = now()
    where (public.store_payment_accounts.livemode = false and excluded.livemode = true)
       or (public.store_payment_accounts.status = 'disconnected' and excluded.livemode = public.store_payment_accounts.livemode);
  return public.store_card_account(client_uuid);
end;
$$;

create or replace function public.store_card_account_status(account_value text, status_value text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if status_value not in ('onboarding', 'ready', 'restricted', 'disconnected') then raise exception 'Unknown account status.'; end if;
  update public.store_payment_accounts set status = status_value, status_checked_at = now(), updated_at = now() where provider_account_id = account_value;
  return found;
end;
$$;

create or replace function public.store_card_switch(client_uuid uuid, on_value boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.store_payment_accounts set card_checkout_on = coalesce(on_value, false), updated_at = now() where client_id = client_uuid;
  if not found then raise exception 'Connect Stripe first.'; end if;
  -- A store that is open with card checkout as its only way to be paid would take orders nobody can pay.
  if not coalesce(on_value, false) then
    update public.commerce_storefronts set status = 'draft', payment_mode = 'not_connected', payment_provider = null, updated_at = now()
    where client_id = client_uuid and status = 'active' and nullif(settings->>'stripe_payment_link', '') is null
      and nullif(settings->>'paypal_url', '') is null and nullif(settings->>'venmo_url', '') is null
      and coalesce(settings->>'order_mode', 'online') = 'online';
  end if;
  return public.store_card_account(client_uuid);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- placing a card order
create or replace function public.store_card_order_result(payment_uuid uuid, replay_value boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'payment_id', p.id, 'order_id', o.id, 'order_number', o.order_number, 'account_id', p.provider_account_id, 'livemode', p.livemode, 'status', p.status,
    'session_id', p.session_id, 'amount_minor', p.amount_minor, 'currency', p.currency, 'expires_at', extract(epoch from p.session_expires_at)::bigint,
    'email', o.customer_email, 'store_slug', s.store_slug, 'replay', replay_value,
    'shipping_minor', public.store_card_minor_units(o.shipping_total, p.currency),
    'lines', (select jsonb_agg(jsonb_build_object(
        'name', i.product_name || case when coalesce(i.variant_name, '') = '' or lower(i.variant_name) = 'default' then '' else ' (' || i.variant_name || ')' end,
        'unit_minor', public.store_card_minor_units(i.unit_price, p.currency), 'quantity', i.quantity) order by i.created_at, i.id)
      from public.commerce_order_items i where i.order_id = o.id)
  )
  from public.store_card_payments p join public.commerce_orders o on o.id = p.order_id join public.commerce_storefronts s on s.id = p.storefront_id
  where p.id = payment_uuid
$$;

-- Uses the same hardened order function as every other online order (prices, stock holds, limits, repeat-safe key, shipping fee), then turns it into a card order.
create or replace function public.store_card_order_create(store_slug_value text, items_payload jsonb, customer_payload jsonb, livemode_value boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  store_row public.commerce_storefronts%rowtype;
  account_row public.store_payment_accounts%rowtype;
  order_row public.commerce_orders%rowtype;
  payment_row public.store_card_payments%rowtype;
  placed jsonb;
  no_link boolean;
  amount bigint;
  mode_value text;
begin
  -- The repeat-safe key is required here: without it a retry could make a second order and a second payment page.
  if coalesce(customer_payload->>'idempotency_key', '') !~ '^[A-Za-z0-9_-]{12,120}$' then raise exception 'Checkout session is invalid. Please refresh and try again.'; end if;

  select * into store_row from public.commerce_storefronts where store_slug = store_slug_value and status = 'active' for update;
  if store_row.id is null then raise exception 'Storefront is not available.'; end if;
  select * into account_row from public.store_payment_accounts where client_id = store_row.client_id;
  mode_value := public.store_card_checkout_mode(store_row.client_id);
  if mode_value = 'off' or account_row.livemode is distinct from livemode_value then raise exception 'This store is not taking card payments right now.'; end if;

  -- The order function insists on a payment link. A card-only store has none, so it gets a stand-in that exists only inside this transaction (same way as migration 281).
  no_link := nullif(store_row.settings->>'stripe_payment_link', '') is null and nullif(store_row.settings->>'paypal_url', '') is null and nullif(store_row.settings->>'venmo_url', '') is null;
  if no_link then
    update public.commerce_storefronts set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('paypal_url', 'https://card-checkout.invalid/') where id = store_row.id;
  end if;
  placed := public.create_public_store_order_with_shipping(store_slug_value, items_payload, customer_payload);
  if no_link then
    update public.commerce_storefronts set settings = store_row.settings where id = store_row.id;
  end if;

  select * into order_row from public.commerce_orders where id = (placed->>'order_id')::uuid and storefront_id = store_row.id for update;
  select * into payment_row from public.store_card_payments where order_id = order_row.id;
  if payment_row.id is not null then
    -- The same checkout again (a double press, a lost answer): the same order and the same payment page.
    if payment_row.provider_account_id <> account_row.provider_account_id then raise exception 'Checkout session is invalid. Please refresh and try again.'; end if;
    return public.store_card_order_result(payment_row.id, true);
  end if;
  if coalesce((placed->>'idempotent_replay')::boolean, false) then raise exception 'Checkout session is invalid. Please refresh and try again.'; end if; -- that key was used for another way to pay

  amount := public.store_card_minor_units(order_row.grand_total, order_row.currency_code);
  if amount is null then raise exception 'This store''s currency cannot be paid by card here.'; end if;
  if amount < 50 or amount > 99999999 then raise exception 'This order total cannot be paid by card.'; end if;

  insert into public.store_card_payments (client_id, storefront_id, order_id, provider_account_id, livemode, amount_minor, currency, session_expires_at)
  values (store_row.client_id, store_row.id, order_row.id, account_row.provider_account_id, account_row.livemode, amount, order_row.currency_code, now() + interval '45 minutes')
  returning * into payment_row;

  -- Stock is held a little longer than the payment page lives, so a card paid in the last minute still finds its items.
  update public.commerce_orders
  set payment_provider = 'stripe_checkout', payment_status = 'unpaid', is_test = not account_row.livemode, reservation_expires_at = payment_row.session_expires_at + interval '60 minutes',
      metadata = (metadata - 'payment_instruction') || jsonb_build_object('payment_instruction', 'Customer pays by card into the store''s own Stripe account.', 'card_payment', jsonb_build_object('status', 'creating')),
      updated_at = now()
  where id = order_row.id;
  update public.commerce_order_events set note = 'Order placed. Waiting for the card payment; stock is held until then.' where order_id = order_row.id and event_type = 'order_created';
  -- "You have a new order" is sent when it is paid, not when somebody only opened the card page.
  delete from public.notification_deliveries where client_id = store_row.client_id and template_key = 'new_order' and metadata->>'order_id' = order_row.id::text;

  return public.store_card_order_result(payment_row.id, false);
end;
$$;

create or replace function public.store_card_session_opened(payment_uuid uuid, session_value text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
begin
  if coalesce(session_value, '') !~ '^cs_(test|live)_[A-Za-z0-9_]{4,255}$' then return false; end if;
  select * into p from public.store_card_payments where id = payment_uuid for update;
  if p.id is null or (p.session_id is not null and p.session_id <> session_value) then return false; end if;
  if p.session_id = session_value then return true; end if;
  if p.status <> 'creating' then return false; end if;
  update public.store_card_payments set session_id = session_value, status = 'open', updated_at = now() where id = p.id;
  update public.commerce_orders set metadata = metadata || jsonb_build_object('card_payment', jsonb_build_object('status', 'open')) where id = p.order_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- the money arrived
create or replace function public.store_card_paid(payment_uuid uuid, session_value text, account_value text, intent_value text, amount_value bigint, currency_value text, livemode_value boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  o public.commerce_orders%rowtype;
  line record;
  short_items text;
  reopened boolean := false;
begin
  -- The store's own other Stripe sales arrive here too. Anything we did not start is simply not ours.
  select * into p from public.store_card_payments
  where provider_account_id = account_value and (session_id = session_value or (session_id is null and id = payment_uuid)) for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.status = 'paid' then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;

  if p.amount_minor is distinct from amount_value or p.currency is distinct from upper(currency_value) or p.livemode is distinct from livemode_value then
    if p.needs_attention is null then
      update public.store_card_payments set needs_attention = 'payment_does_not_match', session_id = coalesce(session_id, session_value), payment_intent_id = coalesce(payment_intent_id, intent_value), updated_at = now() where id = p.id;
      insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, note)
      values (p.client_id, p.storefront_id, p.order_id, 'payment_needs_attention', 'A card payment arrived that does not match this order. The order was not marked paid. Check it in Stripe.');
      perform public.store_card_notify(p.client_id, p.order_id, 'card_payment_attention', 'A card payment needs a look', 'A card payment does not match its order, so the order was not marked paid. Open Stripe and check it.');
    end if;
    return jsonb_build_object('ok', false, 'known', true, 'reason', 'payment_does_not_match');
  end if;

  update public.store_card_payments
  set status = 'paid', session_id = coalesce(session_id, session_value), payment_intent_id = intent_value, paid_at = now(), updated_at = now()
  where id = p.id;

  select * into o from public.commerce_orders where id = p.order_id for update;
  if o.reservation_released_at is not null then
    -- The hold had ended and the items went back on sale. The customer has paid, so take the items again even when that oversells, and say so.
    reopened := true;
    for line in
      select i.product_name, i.quantity, v.id as variant_id, v.product_id, v.inventory_quantity, v.reserved_quantity, v.inventory_policy
      from public.commerce_order_items i
      join public.commerce_product_variants v on v.id = i.variant_id and v.storefront_id = p.storefront_id
      join public.commerce_products pr on pr.id = v.product_id and pr.track_inventory
      where i.order_id = p.order_id order by v.id for update of v
    loop
      if line.inventory_policy = 'deny' and line.inventory_quantity - line.reserved_quantity < line.quantity then short_items := concat_ws(', ', short_items, line.product_name); end if;
      update public.commerce_product_variants set reserved_quantity = reserved_quantity + line.quantity, updated_at = now() where id = line.variant_id;
      insert into public.commerce_inventory_movements (client_id, storefront_id, product_id, variant_id, movement_type, quantity_delta, quantity_after, reference_type, reference_id, note)
      values (p.client_id, p.storefront_id, line.product_id, line.variant_id, 'reservation', -line.quantity, line.inventory_quantity - line.reserved_quantity - line.quantity,
              'commerce_order', p.order_id, 'Inventory reserved again: the card payment arrived after the hold ended.');
    end loop;
    if short_items is not null then update public.store_card_payments set needs_attention = 'sold_out_after_hold' where id = p.id; end if;
  end if;

  update public.commerce_orders
  set payment_status = 'paid', status = 'confirmed', paid_at = now(), payment_reference = intent_value, reservation_expires_at = null,
      reservation_released_at = null, cancelled_at = null,
      fulfillment_stage = case when reopened then 'new' else fulfillment_stage end,
      fulfillment_status = case when reopened then 'unfulfilled' else fulfillment_status end,
      fulfillment_note = case when reopened then null else fulfillment_note end,
      metadata = metadata || jsonb_build_object('card_payment', jsonb_strip_nulls(jsonb_build_object('status', 'paid', 'refunded', 0, 'sold_out', short_items))),
      updated_at = now()
  where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, from_status, to_status, note)
  values (p.client_id, p.storefront_id, p.order_id, 'payment_confirmed', o.payment_status, 'paid',
          case when short_items is not null then 'Paid by card after the hold ended. Sold out since then: ' || short_items || '. Restock it or refund the customer.'
               when reopened then 'Paid by card after the hold ended. The items were still available and are held again.'
               else 'Paid by card. The money is in the store''s own Stripe account.' end);
  if p.livemode then
    perform public.store_card_notify(p.client_id, p.order_id, case when short_items is null then 'new_order' else 'card_payment_attention' end,
      case when short_items is null then 'New paid order' else 'Paid order, but an item sold out' end,
      case when short_items is null then 'You have a new order, already paid by card. Sign in to your portal to see it.' else 'A customer paid just after their hold ended and an item has sold out. Restock it or refund the order in your portal.' end);
  end if;
  return jsonb_build_object('ok', true, 'known', true, 'order_number', o.order_number, 'sold_out', short_items);
end;
$$;

-- The payment page was left, timed out or never opened: give the items back right away.
create or replace function public.store_card_closed(payment_uuid uuid, session_value text, account_value text, outcome_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
begin
  if outcome_value not in ('expired', 'cancelled', 'failed') then raise exception 'Unknown outcome.'; end if;
  select * into p from public.store_card_payments
  where provider_account_id = account_value and (session_id = session_value or (session_id is null and id = payment_uuid)) for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.status = 'paid' then return jsonb_build_object('ok', false, 'known', true, 'reason', 'already_paid'); end if;
  if p.status not in ('creating', 'open') then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;

  update public.store_card_payments set status = outcome_value, updated_at = now() where id = p.id;
  update public.commerce_orders
  set payment_status = case when outcome_value = 'failed' then 'failed' else 'cancelled' end, reservation_expires_at = now(),
      fulfillment_note = case outcome_value when 'failed' then 'The card payment did not go through.' when 'expired' then 'The card page timed out before payment.' else 'The customer left the card page without paying.' end,
      metadata = metadata || jsonb_build_object('card_payment', jsonb_build_object('status', outcome_value)), updated_at = now()
  where id = p.order_id and reservation_released_at is null;
  perform public.release_expired_commerce_reservations(p.storefront_id);
  return jsonb_build_object('ok', true, 'known', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- refunds and disputes
create or replace function public.store_card_refund_start(client_uuid uuid, order_uuid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('payment_id', p.id, 'account_id', p.provider_account_id, 'livemode', p.livemode, 'payment_intent_id', p.payment_intent_id,
    'status', p.status, 'currency', p.currency, 'amount_minor', p.amount_minor, 'refunded_minor', p.refunded_minor)
  from public.store_card_payments p where p.client_id = client_uuid and p.order_id = order_uuid
$$;

-- total_refunded_value is Stripe's running total for the charge, so the same news twice, or news in the wrong order, changes nothing.
create or replace function public.store_card_refunded(account_value text, intent_value text, total_refunded_value bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  o public.commerce_orders%rowtype;
  line record;
  back_total bigint;
  whole boolean;
  closing boolean;
  divisor integer;
begin
  select * into p from public.store_card_payments where provider_account_id = account_value and payment_intent_id = intent_value for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.status <> 'paid' then return jsonb_build_object('ok', false, 'known', true, 'reason', 'not_paid'); end if;
  back_total := least(coalesce(total_refunded_value, 0), p.amount_minor);
  if back_total <= p.refunded_minor then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;
  whole := back_total = p.amount_minor;
  divisor := case when public.store_card_minor_units(1, p.currency) = 1 then 1 else 100 end;
  update public.store_card_payments set refunded_minor = back_total, needs_attention = case when whole then null else needs_attention end, updated_at = now() where id = p.id;

  select * into o from public.commerce_orders where id = p.order_id for update;
  -- A full refund before anything was sent also calls the order off and puts the items back on sale. A parcel that is already out keeps its stage.
  closing := whole and o.fulfillment_stage in ('new', 'processing', 'ready_for_pickup');
  if closing and o.reservation_released_at is null then
    for line in
      select i.quantity, v.id as variant_id, v.product_id, v.inventory_quantity, v.reserved_quantity
      from public.commerce_order_items i
      join public.commerce_product_variants v on v.id = i.variant_id and v.storefront_id = p.storefront_id
      join public.commerce_products pr on pr.id = v.product_id and pr.track_inventory
      where i.order_id = p.order_id order by v.id for update of v
    loop
      update public.commerce_product_variants set reserved_quantity = greatest(reserved_quantity - line.quantity, 0), updated_at = now() where id = line.variant_id;
      insert into public.commerce_inventory_movements (client_id, storefront_id, product_id, variant_id, movement_type, quantity_delta, quantity_after, reference_type, reference_id, note)
      values (p.client_id, p.storefront_id, line.product_id, line.variant_id, 'release', line.quantity, line.inventory_quantity - greatest(line.reserved_quantity - line.quantity, 0),
              'commerce_order', p.order_id, 'Order refunded in full before it was sent; reserved inventory released.');
    end loop;
  end if;
  update public.commerce_orders
  set payment_status = case when whole then 'refunded' else 'partially_refunded' end,
      fulfillment_stage = case when closing or (whole and fulfillment_stage = 'delivered') then 'refunded' else fulfillment_stage end,
      fulfillment_status = case when closing then 'cancelled' else fulfillment_status end,
      status = case when closing or (whole and fulfillment_stage = 'delivered') then 'refunded' else status end,
      reservation_released_at = case when closing then coalesce(reservation_released_at, now()) else reservation_released_at end,
      metadata = metadata || jsonb_build_object('card_payment', coalesce(metadata->'card_payment', '{}'::jsonb) || jsonb_build_object('status', 'paid', 'refunded', back_total::numeric / divisor)),
      updated_at = now()
  where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, from_status, to_status, note)
  values (p.client_id, p.storefront_id, p.order_id, 'payment_refunded', o.payment_status, case when whole then 'refunded' else 'partially_refunded' end,
          case when whole then 'Refunded in full to the customer''s card.' else 'Part of the payment was refunded to the customer''s card.' end);
  return jsonb_build_object('ok', true, 'known', true, 'refunded_minor', back_total, 'full', whole);
end;
$$;

-- Trouble the store has to look at in Stripe: a customer disputed the charge with their bank, or a refund bounced.
create or replace function public.store_card_problem(account_value text, intent_value text, problem_value text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  words text;
begin
  words := case problem_value
    when 'disputed' then 'The customer disputed this card payment with their bank. Answer it in Stripe before the deadline shown there.'
    when 'refund_failed' then 'A refund did not reach the customer''s card. Open Stripe to see what to do.' end;
  if words is null then raise exception 'Unknown problem.'; end if;
  select * into p from public.store_card_payments where provider_account_id = account_value and payment_intent_id = intent_value for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.needs_attention is not distinct from problem_value then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;
  update public.store_card_payments set needs_attention = problem_value, updated_at = now() where id = p.id;
  update public.commerce_orders set metadata = metadata || jsonb_build_object('card_payment', coalesce(metadata->'card_payment', '{}'::jsonb) || jsonb_build_object('problem', problem_value)) where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, note) values (p.client_id, p.storefront_id, p.order_id, 'payment_needs_attention', words);
  perform public.store_card_notify(p.client_id, p.order_id, 'card_payment_attention', 'A card payment needs a look', words);
  return jsonb_build_object('ok', true, 'known', true);
end;
$$;

-- For the shopper coming back from the card page. The session id is a long random value only that shopper's browser has.
create or replace function public.store_card_lookup(store_slug_value text, session_value text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.store_card_order_result(p.id, false) || jsonb_build_object('total', o.grand_total)
  from public.store_card_payments p join public.commerce_orders o on o.id = p.order_id join public.commerce_storefronts s on s.id = p.storefront_id
  where p.session_id = session_value and s.store_slug = store_slug_value
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- the guard on card orders
create or replace function public.guard_store_card_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  money text; -- what the payment record says, or null while nothing is paid
begin
  if old.payment_provider is distinct from 'stripe_checkout' and new.payment_provider is distinct from 'stripe_checkout' then return new; end if;
  if old.payment_provider = 'stripe_checkout' and new.payment_provider is distinct from 'stripe_checkout' then raise exception 'A card order cannot become another kind of order.'; end if;
  select * into p from public.store_card_payments where order_id = new.id;
  if p.id is null then raise exception 'This card order has no payment record.'; end if;
  money := case when p.status <> 'paid' then null when p.refunded_minor >= p.amount_minor then 'refunded' when p.refunded_minor > 0 then 'partially_refunded' else 'paid' end;

  if new.fulfillment_stage is distinct from old.fulfillment_stage then
    if new.fulfillment_stage = 'refunded' and money is distinct from 'refunded' then raise exception 'Use the Refund button, so the money really goes back to the customer.'; end if;
    if new.fulfillment_stage = 'cancelled' and money in ('paid', 'partially_refunded') then raise exception 'This order is paid. Refund it in full instead; that also cancels it.'; end if;
    if new.fulfillment_stage = 'cancelled' and p.status in ('creating', 'open') and coalesce(old.reservation_expires_at, now()) > now() then
      raise exception 'The customer is on the card page right now. This order closes by itself if they do not pay.';
    end if;
    if new.fulfillment_stage in ('processing', 'ready_for_pickup', 'shipped', 'delivered') and money is null then raise exception 'This order is not paid yet.'; end if;
  end if;
  if new.payment_status is distinct from old.payment_status then
    if money is not null and new.payment_status <> money then raise exception 'The payment status of a card order comes from the card payment.'; end if;
    if money is null and new.payment_status in ('paid', 'authorized', 'partially_refunded', 'refunded') then raise exception 'The payment status of a card order comes from the card payment.'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_store_card_order_trigger on public.commerce_orders;
create trigger guard_store_card_order_trigger before update on public.commerce_orders for each row execute function public.guard_store_card_order();

-- ---------------------------------------------------------------------------------------------------------------------------- three existing functions, one addition each
create or replace function public.get_my_stripe_ready_storefront_settings()
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  result jsonb;
  storefront_uuid uuid;
begin
  result:=public.get_my_live_storefront_settings();
  storefront_uuid:=(result->>'id')::uuid;
  return result||jsonb_build_object(
    'stripe_payment_link',(
      select nullif(settings->>'stripe_payment_link','')
      from public.commerce_storefronts where id=storefront_uuid
    ),
    'card_checkout',jsonb_build_object(
      'mode',public.store_card_checkout_mode(public.current_client_id()),
      'account',coalesce((select a.status from public.store_payment_accounts a where a.client_id=public.current_client_id()),'none'),
      'on',coalesce((select a.card_checkout_on from public.store_payment_accounts a where a.client_id=public.current_client_id()),false),
      'live',coalesce((select a.livemode from public.store_payment_accounts a where a.client_id=public.current_client_id()),false)
    )
  );
end;
$$;

create or replace function public.get_public_stripe_ready_commerce_storefront(store_slug_value text)
returns jsonb
language plpgsql
stable
security definer
set search_path=public
as $$
declare
  result jsonb;
  stripe_link text;
  card_mode text;
begin
  result:=public.get_public_commerce_storefront(store_slug_value);
  if result is null then return null; end if;
  select nullif(settings->>'stripe_payment_link',''),public.store_card_checkout_mode(client_id) into stripe_link,card_mode
  from public.commerce_storefronts where store_slug=store_slug_value and status='active';
  return jsonb_set(result,'{store}',coalesce(result->'store','{}'::jsonb)||jsonb_build_object('stripe_payment_link',stripe_link,'card_checkout',card_mode));
end;
$$;

create or replace function public.save_my_stripe_ready_storefront_settings(
  store_name_value text,
  stripe_payment_link_value text default null,
  legacy_paypal_url_value text default null,
  legacy_venmo_url_value text default null,
  payment_note_value text default null,
  make_live boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  client_uuid uuid;
  storefront_uuid uuid;
  client_qa_only boolean:=false;
  clean_stripe text:=nullif(btrim(coalesce(stripe_payment_link_value,'')),'');
  clean_paypal text:=nullif(btrim(coalesce(legacy_paypal_url_value,'')),'');
  clean_venmo text:=nullif(btrim(coalesce(legacy_venmo_url_value,'')),'');
  card_mode text;
begin
  client_uuid:=public.current_client_id();
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  select coalesce(qa_only,false) into client_qa_only from public.clients where id=client_uuid;
  if client_qa_only then raise exception 'Billing artifacts are forbidden for QA-only clients.'; end if;
  storefront_uuid:=public.ensure_my_commerce_storefront();
  card_mode:=public.store_card_checkout_mode(client_uuid);
  if nullif(btrim(store_name_value),'') is null then raise exception 'Store name is required.'; end if;
  if clean_stripe is not null and clean_stripe !~* '^https://buy\.stripe\.com/[A-Za-z0-9]+' then
    raise exception 'Enter a public Stripe Payment Link beginning with https://buy.stripe.com/.';
  end if;
  if clean_paypal is not null and clean_paypal !~* '^https://(www\.)?(paypal\.me|paypal\.com)/' then raise exception 'Enter a valid legacy PayPal link.'; end if;
  if clean_venmo is not null and clean_venmo !~* '^https://(www\.)?venmo\.com/' then raise exception 'Enter a valid legacy Venmo link.'; end if;
  if make_live and clean_stripe is null and clean_paypal is null and clean_venmo is null and card_mode='off' then raise exception 'Add a public payment link before opening the store.'; end if;

  update public.commerce_storefronts
  set store_name=btrim(store_name_value),
      status=case when make_live then 'active' else 'draft' end,
      payment_mode=case when card_mode='live' or clean_stripe is not null or clean_paypal is not null or clean_venmo is not null then 'live' when card_mode='test' then 'test' else 'not_connected' end,
      payment_provider=case when card_mode<>'off' then 'stripe_checkout' when clean_stripe is not null then 'stripe_payment_link' when clean_paypal is not null then 'paypal_link_legacy' when clean_venmo is not null then 'venmo_link_legacy' else null end,
      settings=coalesce(settings,'{}'::jsonb)||jsonb_build_object('stripe_payment_link',clean_stripe,'paypal_url',clean_paypal,'venmo_url',clean_venmo),
      public_payment_note=nullif(btrim(coalesce(payment_note_value,'')),''),
      updated_at=now()
  where id=storefront_uuid;

  return jsonb_build_object('ok',true,'status',case when make_live then 'active' else 'draft' end,'public_url','/store/'||(select store_slug from public.commerce_storefronts where id=storefront_uuid),'provider',case when card_mode<>'off' then 'stripe_checkout' when clean_stripe is not null then 'stripe' else 'legacy_direct_link' end);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------------- who may call what
do $$
declare
  f text;
begin
  foreach f in array array[
    'store_card_minor_units(numeric,text)', 'store_card_checkout_mode(uuid)', 'store_card_notify(uuid,uuid,text,text,text)', 'store_card_account(uuid)',
    'store_card_account_save(uuid,text,boolean)', 'store_card_account_status(text,text)', 'store_card_switch(uuid,boolean)', 'store_card_order_result(uuid,boolean)',
    'store_card_order_create(text,jsonb,jsonb,boolean)', 'store_card_session_opened(uuid,text)', 'store_card_paid(uuid,text,text,text,bigint,text,boolean)',
    'store_card_closed(uuid,text,text,text)', 'store_card_refund_start(uuid,uuid)', 'store_card_refunded(text,text,bigint)', 'store_card_problem(text,text,text)',
    'store_card_lookup(text,text)', 'guard_store_card_order()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if f <> 'guard_store_card_order()' then execute format('grant execute on function public.%s to service_role', f); end if;
  end loop;
end $$;

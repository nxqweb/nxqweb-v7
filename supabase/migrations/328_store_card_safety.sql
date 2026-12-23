-- 328 (store card safety): promoted from draft 48 on 2026-12-23 (owner said yes in chat). NOT applied until the guarded staging run.
-- What happens when Stripe stops a store's cards, when a refund bounces, and when a card dispute ends.
-- Apply it BEFORE deploying the matching store-card-* functions (they call the two new functions below).
--
-- What changes:
--  * store_card_account_status: the client gets a message in the portal when cards stop working on a store that was taking them. A disconnected account stays
--    disconnected until the client connects again.
--  * store_card_refund_total (new): saves the exact refund total Stripe reports, also when it went DOWN because a refund bounced, so the client can refund again.
--  * store_card_dispute_closed (new): a lost dispute is money that went back to the customer, so the order stops counting as a sale. A won one clears the warning.
--  * store_card_refund_start and store_card_refunded: same text as migration 325 plus the number of bounced refunds and clearing the old warning.
--  * get_public_protected_commerce_checkout (the older test checkout): same text plus "open stores and visible products only", except for the signed-in client the store belongs to, who tests with it.
-- Undo: run the four function texts from migrations 325 and 092 again and drop the two new functions and the new column.

alter table public.store_card_payments add column if not exists refund_bounces integer not null default 0 check (refund_bounces >= 0);
comment on column public.store_card_payments.refund_bounces is 'How often a refund of this payment came back. Part of the repeat-safe key, so a new try is really a new refund.';

create or replace function public.store_card_account_status(account_value text, status_value text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  a public.store_payment_accounts%rowtype;
begin
  if status_value not in ('onboarding', 'ready', 'restricted', 'disconnected') then raise exception 'Unknown account status.'; end if;
  select * into a from public.store_payment_accounts where provider_account_id = account_value for update;
  if a.client_id is null then return false; end if;
  if a.status = 'disconnected' and status_value <> 'disconnected' then return true; end if; -- late news about an account that is already gone
  update public.store_payment_accounts set status = status_value, status_checked_at = now(), updated_at = now() where client_id = a.client_id;
  if a.status = 'ready' and status_value <> 'ready' and a.card_checkout_on then
    perform public.store_card_notify(a.client_id, null, 'card_payments_stopped', 'Your store cannot take cards right now',
      case when status_value = 'disconnected' then 'Your Stripe account was disconnected, so customers cannot pay by card. Open Live store in your portal and connect Stripe again.'
           else 'Stripe paused card payments on your account and needs something from you. Open Live store in your portal, then press Open Stripe.' end);
  end if;
  return true;
end;
$$;

create or replace function public.store_card_refund_start(client_uuid uuid, order_uuid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('payment_id', p.id, 'account_id', p.provider_account_id, 'livemode', p.livemode, 'payment_intent_id', p.payment_intent_id,
    'status', p.status, 'currency', p.currency, 'amount_minor', p.amount_minor, 'refunded_minor', p.refunded_minor, 'attempt', p.refund_bounces)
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
  if back_total <= p.refunded_minor then return jsonb_build_object('ok', true, 'known', true, 'already', true, 'bounced_before', p.refund_bounces > 0); end if;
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
      metadata = metadata || jsonb_build_object('card_payment', (case when whole then coalesce(metadata->'card_payment', '{}'::jsonb) - 'problem' else coalesce(metadata->'card_payment', '{}'::jsonb) end) || jsonb_build_object('status', 'paid', 'refunded', back_total::numeric / divisor)),
      updated_at = now()
  where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, from_status, to_status, note)
  values (p.client_id, p.storefront_id, p.order_id, 'payment_refunded', o.payment_status, case when whole then 'refunded' else 'partially_refunded' end,
          case when whole then 'Refunded in full to the customer''s card.' else 'Part of the payment was refunded to the customer''s card.' end);
  return jsonb_build_object('ok', true, 'known', true, 'refunded_minor', back_total, 'full', whole, 'bounced_before', p.refund_bounces > 0);
end;
$$;

-- The exact total. More than we knew: an ordinary refund. Less: a refund bounced and the money is back in the store's Stripe balance.
create or replace function public.store_card_refund_total(account_value text, intent_value text, total_refunded_value bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  o public.commerce_orders%rowtype;
  back_total bigint;
  divisor integer;
  words text := 'A refund came back: it did not reach the customer''s card and the money is in your Stripe balance again. Refund it again here, or pay the customer back another way.';
begin
  select * into p from public.store_card_payments where provider_account_id = account_value and payment_intent_id = intent_value for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.status <> 'paid' then return jsonb_build_object('ok', false, 'known', true, 'reason', 'not_paid'); end if;
  if p.needs_attention = 'dispute_lost' then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;
  back_total := greatest(least(coalesce(total_refunded_value, 0), p.amount_minor), 0);
  if back_total >= p.refunded_minor then return public.store_card_refunded(account_value, intent_value, back_total); end if;
  divisor := case when public.store_card_minor_units(1, p.currency) = 1 then 1 else 100 end;
  update public.store_card_payments set refunded_minor = back_total, refund_bounces = refund_bounces + 1, needs_attention = 'refund_failed', updated_at = now() where id = p.id;
  select * into o from public.commerce_orders where id = p.order_id for update;
  -- Only the money side is corrected. Whether the order was called off, and what happened to the stock, stays the client's own decision.
  update public.commerce_orders
  set payment_status = case when back_total = 0 then 'paid' else 'partially_refunded' end,
      metadata = metadata || jsonb_build_object('card_payment', coalesce(metadata->'card_payment', '{}'::jsonb) || jsonb_build_object('refunded', back_total::numeric / divisor, 'problem', 'refund_failed')),
      updated_at = now()
  where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, from_status, to_status, note)
  values (p.client_id, p.storefront_id, p.order_id, 'payment_needs_attention', o.payment_status, case when back_total = 0 then 'paid' else 'partially_refunded' end, words);
  return jsonb_build_object('ok', true, 'known', true, 'refunded_minor', back_total, 'full', false, 'bounced', true);
end;
$$;

create or replace function public.store_card_dispute_closed(account_value text, intent_value text, lost_value boolean, amount_value bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.store_card_payments%rowtype;
  o public.commerce_orders%rowtype;
  back_total bigint;
  divisor integer;
  words text;
begin
  select * into p from public.store_card_payments where provider_account_id = account_value and payment_intent_id = intent_value for update;
  if p.id is null then return jsonb_build_object('ok', true, 'known', false); end if;
  if p.status <> 'paid' then return jsonb_build_object('ok', false, 'known', true, 'reason', 'not_paid'); end if;
  if p.needs_attention = 'dispute_lost' then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;
  select * into o from public.commerce_orders where id = p.order_id for update;
  if not coalesce(lost_value, false) then
    if p.needs_attention is distinct from 'disputed' then return jsonb_build_object('ok', true, 'known', true, 'already', true); end if;
    words := 'The card dispute is closed and you keep the money.';
    update public.store_card_payments set needs_attention = null, updated_at = now() where id = p.id;
    update public.commerce_orders set metadata = metadata || jsonb_build_object('card_payment', (metadata->'card_payment') - 'problem'), updated_at = now() where id = p.order_id;
    insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, note) values (p.client_id, p.storefront_id, p.order_id, 'payment_dispute_closed', words);
    perform public.store_card_notify(p.client_id, p.order_id, 'card_payment_attention', 'A card dispute was decided for you', words);
    return jsonb_build_object('ok', true, 'known', true);
  end if;
  back_total := least(p.refunded_minor + greatest(coalesce(amount_value, 0), 0), p.amount_minor);
  if back_total <= 0 then return jsonb_build_object('ok', false, 'known', true, 'reason', 'no_amount'); end if;
  divisor := case when public.store_card_minor_units(1, p.currency) = 1 then 1 else 100 end;
  words := 'The bank decided the dispute for the customer, so the money went back to them. This order no longer counts as a sale.';
  update public.store_card_payments set refunded_minor = back_total, needs_attention = 'dispute_lost', updated_at = now() where id = p.id;
  update public.commerce_orders
  set payment_status = case when back_total = p.amount_minor then 'refunded' else 'partially_refunded' end,
      metadata = metadata || jsonb_build_object('card_payment', coalesce(metadata->'card_payment', '{}'::jsonb) || jsonb_build_object('refunded', back_total::numeric / divisor, 'problem', 'dispute_lost')),
      updated_at = now()
  where id = p.order_id;
  insert into public.commerce_order_events (client_id, storefront_id, order_id, event_type, from_status, to_status, note)
  values (p.client_id, p.storefront_id, p.order_id, 'payment_dispute_closed', o.payment_status, case when back_total = p.amount_minor then 'refunded' else 'partially_refunded' end, words);
  perform public.store_card_notify(p.client_id, p.order_id, 'card_payment_attention', 'A card dispute was lost', words);
  return jsonb_build_object('ok', true, 'known', true, 'refunded_minor', back_total);
end;
$$;

-- The older test checkout: a store that is not open, or a product the client has not made visible, is shown only to that client.
create or replace function public.get_public_protected_commerce_checkout(store_slug_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_storefront public.commerce_storefronts%rowtype;
  products_payload jsonb;
begin
  select *
  into target_storefront
  from public.commerce_storefronts
  where store_slug = lower(trim(store_slug_input))
    and status <> 'disabled'
    and (status = 'active' or client_id = public.current_client_id())
  limit 1;

  if target_storefront.id is null then
    raise exception 'Storefront not found';
  end if;

  select coalesce(jsonb_agg(product_row order by (product_row ->> 'name')), '[]'::jsonb)
  into products_payload
  from (
    select jsonb_build_object(
      'id', product.id,
      'name', product.name,
      'short_description', product.short_description,
      'base_price', product.base_price,
      'currency', product.currency_code,
      'category_name', category.name,
      'requires_shipping', product.requires_shipping,
      'track_inventory', product.track_inventory,
      'variants', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', variant.id,
          'title', variant.title,
          'sku', variant.sku,
          'price', case when variant.price > 0 then variant.price else product.base_price end,
          'available_quantity', case
            when product.track_inventory then greatest(variant.inventory_quantity - variant.reserved_quantity, 0)
            else greatest(variant.inventory_quantity, 0)
          end,
          'inventory_policy', variant.inventory_policy,
          'is_default', variant.is_default
        ) order by variant.is_default desc, variant.title)
        from public.commerce_product_variants variant
        where variant.product_id = product.id
          and variant.storefront_id = target_storefront.id
          and variant.is_active = true
      ), '[]'::jsonb)
    ) as product_row
    from public.commerce_products product
    left join public.commerce_categories category on category.id = product.category_id
    where product.storefront_id = target_storefront.id
      and product.status <> 'archived'
        and (product.status = 'active' or product.client_id = public.current_client_id())
  ) products;

  return jsonb_build_object(
    'storefront', jsonb_build_object(
      'id', target_storefront.id,
      'store_name', target_storefront.store_name,
      'store_slug', target_storefront.store_slug,
      'currency', target_storefront.currency_code,
      'locale', target_storefront.locale,
      'payment_mode', target_storefront.payment_mode,
      'guest_checkout_enabled', target_storefront.guest_checkout_enabled
    ),
    'products', products_payload,
    'checkout_mode', 'protected_test'
  );
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['store_card_refund_total(text,text,bigint)', 'store_card_dispute_closed(text,text,boolean,bigint)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

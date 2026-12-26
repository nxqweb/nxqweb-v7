-- Regression test for migration 325 (promoted from draft 42; card payments into the store's own Stripe). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000041a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','card-one@synthetic.invalid','',now(),'{}','{"business_name":"Card Shop","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000041a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','card-two@synthetic.invalid','',now(),'{}','{"business_name":"Test Shop","product_family_slug":"business"}');
update public.clients set status = 'active' where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000041a%';
insert into public.commerce_storefronts (client_id, store_name, store_slug, status, settings)
select c.id, v.name, v.slug, 'active', v.settings::jsonb
from (values ('eeeeeeee-0000-0000-0000-0000000041a1'::uuid, 'Card Shop', 'card-shop', '{"shipping":{"mode":"flat","flat_fee":5,"free_over":100,"pickup_allowed":true}}'),
             ('eeeeeeee-0000-0000-0000-0000000041a2'::uuid, 'Test Shop', 'test-shop', '{"paypal_url":"https://paypal.me/testshop"}')) as v(uid, name, slug, settings)
join public.clients c on c.auth_user_id = v.uid;
insert into public.commerce_products (id, client_id, storefront_id, name, slug, status, track_inventory, requires_shipping)
select v.id, s.client_id, s.id, v.name, v.slug, 'active', true, true
from (values ('eeeeeeee-0000-0000-0000-00000041f001'::uuid, 'card-shop', 'Candle', 'candle'), ('eeeeeeee-0000-0000-0000-00000041f002'::uuid, 'test-shop', 'Mug', 'mug')) as v(id, store, name, slug)
join public.commerce_storefronts s on s.store_slug = v.store;
insert into public.commerce_product_variants (id, client_id, storefront_id, product_id, title, price, inventory_quantity, inventory_policy, is_active)
select v.id, p.client_id, p.storefront_id, p.id, v.title, v.price, 10, 'deny', true
from (values ('eeeeeeee-0000-0000-0000-00000041b001'::uuid, 'eeeeeeee-0000-0000-0000-00000041f001'::uuid, 'Large', 19.99), ('eeeeeeee-0000-0000-0000-00000041b002'::uuid, 'eeeeeeee-0000-0000-0000-00000041f002'::uuid, 'Default', 8.00)) as v(id, product, title, price)
join public.commerce_products p on p.id = v.product;

create function pg_temp.as_user(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claim.role', case when uid is null then 'service_role' else 'authenticated' end, true), set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true),
         set_config('request.jwt.claims', case when uid is null then '{"role":"service_role"}' else jsonb_build_object('role', 'authenticated', 'sub', uid)::text end, true);
$$;
-- one more basket for a store: key, how many
create function pg_temp.basket(store text, variant uuid, n integer, key text, email text default null) returns jsonb language sql as $$
  select public.store_card_order_create(store, jsonb_build_array(jsonb_build_object('variant_id', variant, 'quantity', n)),
    jsonb_build_object('name', 'Sam Shopper', 'email', coalesce(email, key || '@synthetic.invalid'), 'idempotency_key', key, 'delivery_method', 'ship', 'shipping_address', '{"address":"1 Test St"}'::jsonb), store = 'card-shop');
$$;
create function pg_temp.refuses(sql_text text, words text) returns void language plpgsql as $$
begin
  begin execute sql_text; exception when others then
    if sqlerrm not ilike '%' || words || '%' then raise exception 'expected "%", got "%"', words, sqlerrm; end if;
    return;
  end;
  raise exception 'should have been refused: %', sql_text;
end $$;
create function pg_temp.reserved(variant uuid) returns integer language sql as $$ select reserved_quantity from public.commerce_product_variants where id = variant $$;

do $$
declare
  u1 uuid := 'eeeeeeee-0000-0000-0000-0000000041a1';
  c1 uuid; c2 uuid;
  v1 uuid := 'eeeeeeee-0000-0000-0000-00000041b001';
  v2 uuid := 'eeeeeeee-0000-0000-0000-00000041b002';
  r jsonb; r2 jsonb; ans jsonb; o public.commerce_orders%rowtype; f text; n integer;
begin
  select id into c1 from public.clients where auth_user_id = u1;
  select id into c2 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000041a2';

  -- nobody but the server can touch any of it
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'store_card_%' or p.proname = 'guard_store_card_order') loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then raise exception '% must be server only', f; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.store_card_payments', 'select') or has_table_privilege('anon', 'public.store_payment_accounts', 'select') or has_table_privilege('authenticated', 'public.store_payment_accounts', 'update') then raise exception 'the payment tables must be private'; end if;

  -- a store with no Stripe: no card button, no card order, page and portal say so
  if public.get_public_stripe_ready_commerce_storefront('card-shop')->'store'->>'card_checkout' <> 'off' then raise exception 'card must start off'; end if;
  perform pg_temp.refuses(format('select pg_temp.basket(%L,%L,1,%L)', 'card-shop', v1, 'key-none-0001'), 'not taking card payments');

  -- connecting: onboarding is not enough, the first account wins, ready turns the button on
  r := public.store_card_account_save(c1, 'acct_CardShop01', true);
  if r->>'status' <> 'onboarding' or public.store_card_checkout_mode(c1) <> 'off' then raise exception 'onboarding must not take cards: %', r; end if;
  if public.store_card_account_save(c1, 'acct_Second0001', true)->>'account_id' <> 'acct_CardShop01' then raise exception 'a second account must not replace the first'; end if;
  if public.store_card_account_save(c1, 'acct_Second0001', false)->>'account_id' <> 'acct_CardShop01' then raise exception 'a test account must not replace a live one'; end if;
  perform public.store_card_account_status('acct_CardShop01', 'ready');
  if public.get_public_stripe_ready_commerce_storefront('card-shop')->'store'->>'card_checkout' <> 'live' then raise exception 'ready must show the card button'; end if;
  -- a disconnected account can be replaced by a new one
  perform public.store_card_account_status('acct_CardShop01', 'disconnected');
  if public.store_card_checkout_mode(c1) <> 'off' or public.store_card_account_save(c1, 'acct_Other0001', true)->>'account_id' <> 'acct_Other0001' then raise exception 'reconnecting must work'; end if;
  perform public.store_card_account_status('acct_Other0001', 'disconnected');
  perform public.store_card_account_save(c1, 'acct_CardShop01', true);
  perform public.store_card_account_status('acct_CardShop01', 'ready');
  perform public.store_card_account_save(c2, 'acct_TestShop01', false);
  perform public.store_card_account_status('acct_TestShop01', 'ready');
  if public.get_public_stripe_ready_commerce_storefront('test-shop')->'store'->>'card_checkout' <> 'test' then raise exception 'a test account must say test'; end if;

  -- a server in the wrong mode is refused, so a practice key can never serve a live store
  perform pg_temp.refuses(format('select public.store_card_order_create(%L, %L::jsonb, %L::jsonb, false)', 'card-shop', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), '{"name":"A","email":"a@synthetic.invalid","idempotency_key":"key-mode-00001"}'), 'not taking card payments');
  perform pg_temp.refuses(format('select public.store_card_order_create(%L, %L::jsonb, %L::jsonb, true)', 'card-shop', jsonb_build_array(jsonb_build_object('variant_id', v1, 'quantity', 1)), '{"name":"A","email":"a@synthetic.invalid"}'), 'Checkout session is invalid');

  -- the order: server price plus shipping, stock held, no payment link left behind, no "new order" message yet
  r := pg_temp.basket('card-shop', v1, 2, 'key-order-0001');
  if (r->>'amount_minor')::int <> 4498 or (r->>'shipping_minor')::int <> 500 or r->>'currency' <> 'USD' or r->>'account_id' <> 'acct_CardShop01' then raise exception 'amounts wrong: %', r; end if;
  if r->'lines' <> '[{"name":"Candle (Large)","quantity":2,"unit_minor":1999}]'::jsonb then raise exception 'lines wrong: %', r; end if;
  select * into o from public.commerce_orders where id = (r->>'order_id')::uuid;
  if o.payment_provider <> 'stripe_checkout' or o.is_test or o.payment_status <> 'unpaid' or o.reservation_expires_at < now() + interval '100 minutes' then raise exception 'order wrong: %', row_to_json(o); end if;
  if (select settings ? 'paypal_url' from public.commerce_storefronts where store_slug = 'card-shop') then raise exception 'the stand-in link must not stay'; end if;
  if pg_temp.reserved(v1) <> 2 then raise exception 'stock must be held'; end if;
  if exists (select 1 from public.notification_deliveries where metadata->>'order_id' = o.id::text) then raise exception 'no new-order message before it is paid'; end if;

  -- the same checkout again gives the same order and payment
  r2 := pg_temp.basket('card-shop', v1, 2, 'key-order-0001');
  if r2->>'payment_id' <> r->>'payment_id' or not (r2->>'replay')::boolean or pg_temp.reserved(v1) <> 2 then raise exception 'a retry must not make a second order: %', r2; end if;

  -- opening the payment page is recorded once
  if public.store_card_session_opened((r->>'payment_id')::uuid, 'https://evil.invalid') then raise exception 'odd session ids must be refused'; end if;
  if not public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_live_order1') or not public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_live_order1') then raise exception 'session must be recorded, twice is fine'; end if;
  if public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_live_other') then raise exception 'a second session must be refused'; end if;

  -- while the shopper is paying the client cannot cancel, send, or mark it paid by hand
  perform pg_temp.as_user(u1);
  perform pg_temp.refuses(format('select public.update_my_commerce_order(%L, %L)', o.id, 'cancelled'), 'on the card page');
  perform pg_temp.refuses(format('select public.update_my_commerce_order(%L, %L)', o.id, 'processing'), 'not paid yet');
  perform pg_temp.refuses(format('select public.confirm_my_direct_payment_order(%L)', o.id), 'not a direct-payment order');
  perform pg_temp.refuses(format('select public.confirm_my_late_direct_payment(%L)', o.id), 'not a direct-payment order');
  perform pg_temp.as_user(null);
  perform pg_temp.refuses(format('update public.commerce_orders set payment_status = %L where id = %L', 'paid', o.id), 'comes from the card payment');
  perform pg_temp.refuses(format('update public.commerce_orders set payment_provider = %L where id = %L', 'direct_link_manual_confirmation', o.id), 'cannot become');

  -- money: not ours, wrong amount, wrong currency, wrong account, then right, then the same news again
  if (public.store_card_paid(null, 'cs_live_somebodyelse', 'acct_CardShop01', 'pi_x', 4498, 'usd', true)->>'known')::boolean then raise exception 'unknown sales must be ignored'; end if;
  if (public.store_card_paid(null, 'cs_live_order1', 'acct_TestShop01', 'pi_x', 4498, 'usd', true)->>'known')::boolean then raise exception 'another store''s account must not pay this order'; end if;
  ans := public.store_card_paid(null, 'cs_live_order1', 'acct_CardShop01', 'pi_1', 4497, 'usd', true);
  if (ans->>'ok')::boolean or (select payment_status from public.commerce_orders where id = o.id) <> 'unpaid' then raise exception 'a wrong amount must not pay the order: %', ans; end if;
  if (public.store_card_paid(null, 'cs_live_order1', 'acct_CardShop01', 'pi_1', 4498, 'eur', true)->>'ok')::boolean then raise exception 'a wrong currency must not pay the order'; end if;
  if (select count(*) from public.notification_deliveries where metadata->>'order_id' = o.id::text and template_key = 'card_payment_attention') <> 1 then raise exception 'a mismatch must be reported once'; end if;
  ans := public.store_card_paid(null, 'cs_live_order1', 'acct_CardShop01', 'pi_1', 4498, 'usd', true);
  select * into o from public.commerce_orders where id = o.id;
  if not (ans->>'ok')::boolean or o.payment_status <> 'paid' or o.status <> 'confirmed' or o.reservation_expires_at is not null or o.payment_reference <> 'pi_1' or o.paid_at is null then raise exception 'paid wrong: % %', ans, row_to_json(o); end if;
  if not (public.store_card_paid(null, 'cs_live_order1', 'acct_CardShop01', 'pi_1', 4498, 'usd', true)->>'already')::boolean then raise exception 'the same news twice must do nothing'; end if;
  if (select count(*) from public.notification_deliveries where metadata->>'order_id' = o.id::text and template_key = 'new_order') <> 1 then raise exception 'exactly one new-order message, when paid'; end if;
  if (public.store_card_closed(null, 'cs_live_order1', 'acct_CardShop01', 'expired')->>'ok')::boolean then raise exception 'a paid order must not close'; end if;

  -- a paid order cannot be cancelled or called refunded by hand, but it can be prepared
  perform pg_temp.as_user(u1);
  perform pg_temp.refuses(format('select public.update_my_commerce_order(%L, %L)', o.id, 'cancelled'), 'Refund it in full');
  perform public.update_my_commerce_order(o.id, 'processing');
  perform pg_temp.as_user(null);

  -- refunds: part, the same again, older news, then all of it (which closes the order and frees the stock)
  if public.store_card_refund_start(c2, o.id) is not null then raise exception 'another client must not see this payment'; end if;
  if public.store_card_refund_start(c1, o.id)->>'payment_intent_id' <> 'pi_1' then raise exception 'refund lookup wrong'; end if;
  perform public.store_card_refunded('acct_CardShop01', 'pi_1', 1000);
  select * into o from public.commerce_orders where id = o.id;
  if o.payment_status <> 'partially_refunded' or o.fulfillment_stage <> 'processing' or (o.metadata->'card_payment'->>'refunded')::numeric <> 10 or pg_temp.reserved(v1) <> 2 then raise exception 'part refund wrong: %', row_to_json(o); end if;
  if not (public.store_card_refunded('acct_CardShop01', 'pi_1', 1000)->>'already')::boolean or not (public.store_card_refunded('acct_CardShop01', 'pi_1', 500)->>'already')::boolean then raise exception 'repeated or older refund news must do nothing'; end if;
  if (public.store_card_refunded('acct_TestShop01', 'pi_1', 4498)->>'known')::boolean then raise exception 'another account must not refund this order'; end if;
  if not (public.store_card_refunded('acct_CardShop01', 'pi_1', 4498)->>'full')::boolean then raise exception 'full refund wrong'; end if;
  select * into o from public.commerce_orders where id = o.id;
  if o.payment_status <> 'refunded' or o.fulfillment_stage <> 'refunded' or pg_temp.reserved(v1) <> 0 then raise exception 'full refund must close the order and free the stock: %', row_to_json(o); end if;

  -- leaving the card page gives the stock back at once, and the next try is a new order
  r := pg_temp.basket('card-shop', v1, 3, 'key-leave-0001');
  perform public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_live_leave1');
  if not (public.store_card_closed(null, 'cs_live_leave1', 'acct_CardShop01', 'cancelled')->>'ok')::boolean then raise exception 'close wrong'; end if;
  select * into o from public.commerce_orders where id = (r->>'order_id')::uuid;
  if o.fulfillment_stage <> 'cancelled' or o.payment_status <> 'cancelled' or pg_temp.reserved(v1) <> 0 or o.fulfillment_note not like 'The customer left%' then raise exception 'leaving must free the stock: %', row_to_json(o); end if;

  -- money that still arrives afterwards is kept: the order opens again; when sold out meanwhile the store is told
  update public.commerce_product_variants set inventory_quantity = 2 where id = v1;
  ans := public.store_card_paid(null, 'cs_live_leave1', 'acct_CardShop01', 'pi_2', 6497, 'usd', true);
  select * into o from public.commerce_orders where id = o.id;
  if ans->>'sold_out' <> 'Candle' or o.payment_status <> 'paid' or o.fulfillment_stage <> 'new' or pg_temp.reserved(v1) <> 3 then raise exception 'late money wrong: % %', ans, row_to_json(o); end if;
  if (select needs_attention from public.store_card_payments where order_id = o.id) <> 'sold_out_after_hold' then raise exception 'sold out must be flagged'; end if;
  perform public.store_card_refunded('acct_CardShop01', 'pi_2', 6497);
  if pg_temp.reserved(v1) <> 0 then raise exception 'refunding it must free exactly what it took'; end if;
  update public.commerce_product_variants set inventory_quantity = 10 where id = v1;

  -- the payment page never told us its id (a crash in between): the payment id inside Stripe's answer still finds the order
  r := pg_temp.basket('card-shop', v1, 1, 'key-crash-0001');
  if not (public.store_card_paid((r->>'payment_id')::uuid, 'cs_live_crash1', 'acct_CardShop01', 'pi_3', 2499, 'usd', true)->>'ok')::boolean then raise exception 'crash recovery wrong'; end if;
  -- shipped, then fully refunded: the parcel keeps its stage, the money says refunded, delivery still works
  perform pg_temp.as_user(u1);
  perform public.update_my_commerce_order((r->>'order_id')::uuid, 'processing');
  perform public.update_my_commerce_order((r->>'order_id')::uuid, 'shipped');
  perform pg_temp.as_user(null);
  perform public.store_card_refunded('acct_CardShop01', 'pi_3', 2499);
  select * into o from public.commerce_orders where id = (r->>'order_id')::uuid;
  if o.fulfillment_stage <> 'shipped' or o.payment_status <> 'refunded' or pg_temp.reserved(v1) <> 1 then raise exception 'a shipped refund wrong: %', row_to_json(o); end if;
  perform pg_temp.as_user(u1);
  perform public.update_my_commerce_order(o.id, 'delivered');
  perform pg_temp.as_user(null);
  if (public.store_card_problem('acct_CardShop01', 'pi_3', 'disputed')->>'known')::boolean is not true or (public.store_card_problem('acct_CardShop01', 'pi_3', 'disputed')->>'already')::boolean is not true then raise exception 'dispute wrong'; end if;

  -- the automatic clean-up closes an abandoned card order once its hold is over
  r := pg_temp.basket('card-shop', v1, 1, 'key-sweep-0001');
  update public.commerce_orders set reservation_expires_at = now() - interval '1 minute' where id = (r->>'order_id')::uuid;
  perform public.release_expired_commerce_reservations(null);
  if (select fulfillment_stage from public.commerce_orders where id = (r->>'order_id')::uuid) <> 'cancelled' then raise exception 'the clean-up must still work'; end if;

  -- a test account only ever makes test orders, and never a "new order" message
  r := pg_temp.basket('test-shop', v2, 1, 'key-test-00001');
  perform public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_test_one1');
  perform public.store_card_paid(null, 'cs_test_one1', 'acct_TestShop01', 'pi_t', 800, 'usd', false);
  select * into o from public.commerce_orders where id = (r->>'order_id')::uuid;
  if not o.is_test or o.payment_status <> 'paid' or exists (select 1 from public.notification_deliveries where metadata->>'order_id' = o.id::text) then raise exception 'test payments must stay test orders: %', row_to_json(o); end if;
  if (select settings->>'paypal_url' from public.commerce_storefronts where store_slug = 'test-shop') <> 'https://paypal.me/testshop' then raise exception 'the store''s own payment link must stay'; end if;
  -- a key already used for a payment-link order cannot turn into a card order
  perform public.create_public_store_order_with_shipping('test-shop', jsonb_build_array(jsonb_build_object('variant_id', v2, 'quantity', 1)), '{"name":"B","email":"b@synthetic.invalid","idempotency_key":"key-mixed-0001"}');
  perform pg_temp.refuses(format('select pg_temp.basket(%L,%L,1,%L,%L)', 'test-shop', v2, 'key-mixed-0001', 'b@synthetic.invalid'), 'Checkout session is invalid');

  -- the shopper's own look-up needs both the store and the session
  if public.store_card_lookup('test-shop', 'cs_test_one1')->>'status' <> 'paid' or public.store_card_lookup('card-shop', 'cs_test_one1') is not null then raise exception 'look-up wrong'; end if;

  -- opening a store: a ready Stripe account is enough; switching cards off closes a card-only store instead of leaving orders nobody can pay
  perform pg_temp.as_user(u1);
  if public.save_my_stripe_ready_storefront_settings('Card Shop', null, null, null, null, true)->>'status' <> 'active' then raise exception 'a card-ready store must be able to open'; end if;
  if public.get_my_stripe_ready_storefront_settings()->'card_checkout' <> '{"mode":"live","account":"ready","on":true,"live":true}'::jsonb then raise exception 'portal facts wrong: %', public.get_my_stripe_ready_storefront_settings()->'card_checkout'; end if;
  perform pg_temp.as_user(null);
  perform public.store_card_switch(c1, false);
  if (select status from public.commerce_storefronts where store_slug = 'card-shop') <> 'draft' then raise exception 'a card-only store must close when cards are switched off'; end if;
  perform pg_temp.as_user(u1);
  perform pg_temp.refuses('select public.save_my_stripe_ready_storefront_settings(''Card Shop'', null, null, null, null, true)', 'Add a public payment link');
  perform pg_temp.as_user(null);
  perform public.store_card_switch(c2, false);
  if (select status from public.commerce_storefronts where store_slug = 'test-shop') <> 'active' then raise exception 'a store with a payment link stays open'; end if;

  -- currencies
  if public.store_card_minor_units(12.34, 'usd') <> 1234 or public.store_card_minor_units(500, 'JPY') <> 500 or public.store_card_minor_units(1.5, 'JPY') is not null or public.store_card_minor_units(1, 'KWD') is not null then raise exception 'minor units wrong'; end if;
  if public.store_card_account_save(c2, 'acct_LiveShop02', true)->>'account_id' <> 'acct_LiveShop02' then raise exception 'going live must replace the test account'; end if;
end $$;

select 'DRAFT_TEST_OK';
rollback;

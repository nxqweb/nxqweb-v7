-- Regression test for migration 328 (promoted from draft 48; stopped card payments, bounced refunds, closed disputes, the older test checkout). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000048a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','safe-one@synthetic.invalid','',now(),'{}','{"business_name":"Safe Shop","product_family_slug":"business"}'),
 ('eeeeeeee-0000-0000-0000-0000000048a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','safe-two@synthetic.invalid','',now(),'{}','{"business_name":"Other Shop","product_family_slug":"business"}');
update public.clients set status = 'active' where auth_user_id::text like 'eeeeeeee-0000-0000-0000-0000000048a%';
insert into public.commerce_storefronts (client_id, store_name, store_slug, status, settings)
select c.id, 'Safe Shop', 'safe-shop', 'active', '{}'::jsonb from public.clients c where c.auth_user_id = 'eeeeeeee-0000-0000-0000-0000000048a1';
insert into public.commerce_products (id, client_id, storefront_id, name, slug, status, track_inventory, requires_shipping)
select v.id, s.client_id, s.id, v.name, v.slug, v.status, true, true
from (values ('eeeeeeee-0000-0000-0000-00000048f001'::uuid, 'Candle', 'candle', 'active'), ('eeeeeeee-0000-0000-0000-00000048f002'::uuid, 'Secret Mug', 'secret-mug', 'draft')) as v(id, name, slug, status)
join public.commerce_storefronts s on s.store_slug = 'safe-shop';
insert into public.commerce_product_variants (id, client_id, storefront_id, product_id, title, price, inventory_quantity, inventory_policy, is_active)
select 'eeeeeeee-0000-0000-0000-00000048b001', p.client_id, p.storefront_id, p.id, 'Default', 20, 10, 'deny', true from public.commerce_products p where p.id = 'eeeeeeee-0000-0000-0000-00000048f001';

create function pg_temp.as_user(uid uuid, who text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claim.role', case when uid is null then who else 'authenticated' end, true), set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true),
         set_config('request.jwt.claims', case when uid is null then jsonb_build_object('role', who)::text else jsonb_build_object('role', 'authenticated', 'sub', uid)::text end, true);
$$;
create function pg_temp.paid_order(key text, n integer) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := public.store_card_order_create('safe-shop', jsonb_build_array(jsonb_build_object('variant_id', 'eeeeeeee-0000-0000-0000-00000048b001', 'quantity', n)),
    jsonb_build_object('name', 'Sam Shopper', 'email', key || '@synthetic.invalid', 'idempotency_key', key, 'delivery_method', 'ship', 'shipping_address', '{"address":"1 Test St"}'::jsonb), true);
  perform public.store_card_session_opened((r->>'payment_id')::uuid, 'cs_live_' || replace(key, '-', ''));
  if not (public.store_card_paid(null, 'cs_live_' || replace(key, '-', ''), 'acct_SafeShop01', 'pi_' || replace(key, '-', ''), (r->>'amount_minor')::bigint, 'usd', true)->>'ok')::boolean then raise exception 'payment setup failed'; end if;
  return (r->>'order_id')::uuid;
end $$;

do $$
declare
  c1 uuid; o public.commerce_orders%rowtype; oid uuid; ans jsonb; f text; n integer;
begin
  select id into c1 from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000048a1';
  foreach f in array array['store_card_account_status(text,text)', 'store_card_refund_start(uuid,uuid)', 'store_card_refunded(text,text,bigint)', 'store_card_refund_total(text,text,bigint)', 'store_card_dispute_closed(text,text,boolean,bigint)'] loop
    if has_function_privilege('anon', 'public.' || f, 'execute') or has_function_privilege('authenticated', 'public.' || f, 'execute') then raise exception '% must be server only', f; end if;
  end loop;

  -- the client hears about it once when cards stop, and not while they are still signing up
  perform public.store_card_account_save(c1, 'acct_SafeShop01', true);
  perform public.store_card_account_status('acct_SafeShop01', 'restricted');
  if exists (select 1 from public.notification_deliveries where client_id = c1 and template_key = 'card_payments_stopped') then raise exception 'an unfinished sign-up is not a stop'; end if;
  perform public.store_card_account_status('acct_SafeShop01', 'ready');
  perform public.store_card_account_status('acct_SafeShop01', 'restricted');
  perform public.store_card_account_status('acct_SafeShop01', 'restricted');
  select count(*) into n from public.notification_deliveries where client_id = c1 and template_key = 'card_payments_stopped';
  if n <> 1 then raise exception 'exactly one message expected, got %', n; end if;
  perform public.store_card_account_status('acct_SafeShop01', 'ready');
  if public.store_card_checkout_mode(c1) <> 'live' then raise exception 'cards must come back'; end if;
  if public.store_card_account_status('acct_Unknown0001', 'ready') then raise exception 'an unknown account must do nothing'; end if;

  -- a refund that bounces: the order can be refunded again, and stock and stage are left alone
  oid := pg_temp.paid_order('key-bounce-01', 2);
  perform public.store_card_refund_total('acct_SafeShop01', 'pi_keybounce01', 4000);
  select * into o from public.commerce_orders where id = oid;
  if o.payment_status <> 'refunded' or o.fulfillment_stage <> 'refunded' then raise exception 'a higher total must work like an ordinary refund: %', row_to_json(o); end if;
  perform public.store_card_problem('acct_SafeShop01', 'pi_keybounce01', 'refund_failed');
  ans := public.store_card_refund_total('acct_SafeShop01', 'pi_keybounce01', 0);
  select * into o from public.commerce_orders where id = oid;
  if not (ans->>'bounced')::boolean or o.payment_status <> 'paid' or (o.metadata->'card_payment'->>'refunded')::numeric <> 0 or o.metadata->'card_payment'->>'problem' <> 'refund_failed' or o.fulfillment_stage <> 'refunded' then raise exception 'bounce wrong: % %', ans, row_to_json(o); end if;
  if (select reserved_quantity from public.commerce_product_variants where id = 'eeeeeeee-0000-0000-0000-00000048b001') <> 0 then raise exception 'a bounce must not touch the stock'; end if;
  if (public.store_card_refund_start(c1, oid)->>'attempt')::integer <> 1 or (public.store_card_refund_start(c1, oid)->>'refunded_minor')::bigint <> 0 then raise exception 'the next try must count as new'; end if;
  if not (public.store_card_refunded('acct_SafeShop01', 'pi_keybounce01', 0)->>'bounced_before')::boolean then raise exception 'late news must be recognisable'; end if;
  perform public.store_card_refund_total('acct_SafeShop01', 'pi_keybounce01', 4000);
  select * into o from public.commerce_orders where id = oid;
  if o.payment_status <> 'refunded' or o.metadata->'card_payment' ? 'problem' then raise exception 'the second refund must clear the warning: %', row_to_json(o); end if;

  -- part refund, another part, and the second one bounces
  oid := pg_temp.paid_order('key-partly-01', 1);
  perform public.store_card_refunded('acct_SafeShop01', 'pi_keypartly01', 500);
  perform public.store_card_refunded('acct_SafeShop01', 'pi_keypartly01', 900);
  perform public.store_card_refund_total('acct_SafeShop01', 'pi_keypartly01', 500);
  select * into o from public.commerce_orders where id = oid;
  if o.payment_status <> 'partially_refunded' or (o.metadata->'card_payment'->>'refunded')::numeric <> 5 then raise exception 'part bounce wrong: %', row_to_json(o); end if;

  -- disputes: won clears the warning, lost takes the sale away, late refund news does not bring it back
  oid := pg_temp.paid_order('key-disput-01', 1);
  perform public.store_card_problem('acct_SafeShop01', 'pi_keydisput01', 'disputed');
  perform public.store_card_dispute_closed('acct_SafeShop01', 'pi_keydisput01', false, 2000);
  select * into o from public.commerce_orders where id = oid;
  if o.payment_status <> 'paid' or o.metadata->'card_payment' ? 'problem' then raise exception 'won dispute wrong: %', row_to_json(o); end if;
  perform public.store_card_problem('acct_SafeShop01', 'pi_keydisput01', 'disputed');
  perform public.store_card_dispute_closed('acct_SafeShop01', 'pi_keydisput01', true, 2000);
  if not (public.store_card_dispute_closed('acct_SafeShop01', 'pi_keydisput01', true, 2000)->>'already')::boolean then raise exception 'the same news twice must do nothing'; end if;
  perform public.store_card_refund_total('acct_SafeShop01', 'pi_keydisput01', 0);
  select * into o from public.commerce_orders where id = oid;
  if o.payment_status <> 'refunded' or o.metadata->'card_payment'->>'problem' <> 'dispute_lost' or o.fulfillment_stage <> 'new' then raise exception 'lost dispute wrong: %', row_to_json(o); end if;
  if (public.store_card_dispute_closed('acct_SafeShop01', 'pi_somebodyelse', true, 2000)->>'known')::boolean then raise exception 'other payments must be ignored'; end if;

  -- a disconnected account stays disconnected until the client connects again
  perform public.store_card_account_status('acct_SafeShop01', 'disconnected');
  perform public.store_card_account_status('acct_SafeShop01', 'ready');
  if public.store_card_checkout_mode(c1) <> 'off' then raise exception 'late news must not reconnect an account'; end if;

  -- the older test checkout: strangers see visible products of open stores, the client sees all of their own
  perform pg_temp.as_user(null, 'anon');
  if jsonb_array_length(public.get_public_protected_commerce_checkout('safe-shop')->'products') <> 1 then raise exception 'a hidden product must stay hidden'; end if;
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000048a1');
  if jsonb_array_length(public.get_public_protected_commerce_checkout('safe-shop')->'products') <> 2 then raise exception 'the client must see their own drafts'; end if;
  update public.commerce_storefronts set status = 'draft' where store_slug = 'safe-shop';
  if public.get_public_protected_commerce_checkout('safe-shop')->'storefront' is null then raise exception 'the client must be able to test a closed store'; end if;
  perform pg_temp.as_user('eeeeeeee-0000-0000-0000-0000000048a2');
  begin
    perform public.get_public_protected_commerce_checkout('safe-shop');
    raise exception 'another client must not see a closed store';
  exception when others then if sqlerrm not like 'Storefront not found%' then raise; end if; end;
end $$;
select 'DRAFT_TEST_OK';
rollback;

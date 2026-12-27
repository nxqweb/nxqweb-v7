-- DRAFT 86, NOT APPLIED. A client's first payment through the plan's Stripe link switches their plan on without a hand step.
-- Today a person has to do two things after the first payment: mark it as received, and tell Terium which Stripe customer belongs to which client. Until both are done the client waits.
-- Now:
--   1. Every client who is shown a pay link gets their own secret pay code. It travels to Stripe in the link and comes back with the payment.
--   2. When Stripe says the payment page was paid, nxq_connect_paying_client() finds the client by that code, checks everything a person would check, and remembers the Stripe
--      customer. The payment is then counted the normal way (apply_verified_billing_provider_event), which switches the plan on, writes the receipt and sets the next date.
--   3. Anything that does not fit (wrong amount, unknown code, a second subscription, a cancelled client) changes nothing and becomes one open item on /owner/exceptions.
--   4. How much of a card payment was sales tax is stored next to it, so receipts show it and it is never taken for income.
--   5. A payment message that arrives late, or in the same second as another message, used to be thrown away: no receipt and no next date. Now the money is always counted.
-- Nothing here charges anyone. Goes with the function ingest-stripe-webhook (same change) and two more events in Stripe: checkout.session.completed and
-- checkout.session.async_payment_succeeded. Apply this first, then deploy the function. Billing stays off until NXQ_BILLING_ENABLED is set.
-- Test: 86_first_payment_by_itself.test.sql, scripts/test-plan-checkout.mjs. Rollback: put the four replaced functions back from 176, 336 and 338; the table and column can stay.
do $$ begin
  if to_regprocedure('public.nxq_client_pays_by_itself(uuid)') is null then raise exception 'Apply migration 338 (payment dates) first.'; end if;
end $$;

-- 1. The pay code. The client code is there so a person can read it in Stripe; the random part cannot be guessed, so nobody can attach their card to somebody else's plan.
create table if not exists public.client_pay_codes (
  client_id uuid primary key references public.clients(id) on delete cascade,
  code text not null unique default lower(replace(gen_random_uuid()::text, '-', '')) check (code ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);
alter table public.client_pay_codes enable row level security;
revoke all on table public.client_pay_codes from public, anon, authenticated, service_role;

create or replace function public.nxq_client_pay_code(target_client_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.client_pay_codes(client_id) values (target_client_id) on conflict (client_id) do nothing;
  return (select regexp_replace(coalesce(c.client_code, 'client'), '[^A-Za-z0-9_-]', '', 'g') || '-' || p.code from public.client_pay_codes p join public.clients c on c.id = p.client_id where p.client_id = target_client_id);
end;
$$;
revoke all on function public.nxq_client_pay_code(uuid) from public, anon, authenticated, service_role;

-- 4. Sales tax inside a card payment, and one payment per Stripe invoice: Stripe tells about the first payment twice (the payment page and the invoice), it is the same money.
alter table public.billing_provider_events add column if not exists tax_amount numeric(12,2) not null default 0;
alter table public.billing_provider_events drop constraint if exists billing_provider_events_tax_within_amount;
alter table public.billing_provider_events add constraint billing_provider_events_tax_within_amount check (tax_amount = 0 or (tax_amount > 0 and amount is not null and tax_amount < amount));
create unique index if not exists billing_provider_events_one_payment_per_invoice on public.billing_provider_events(provider_key, (normalized_payload->>'invoice_id'))
  where event_type = 'payment_succeeded' and normalized_payload->>'invoice_id' is not null;

-- 2 and 3. Called only by the webhook, after Stripe's signature was checked. target_net_amount is what was paid without tax and after discounts.
create or replace function public.nxq_connect_paying_client(target_pay_code text, target_customer_id text, target_net_amount numeric, target_currency text, target_checkout_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.clients%rowtype;
  mine public.billing_provider_customer_links%rowtype;
  problem text;
  words text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if coalesce(target_customer_id, '') !~ '^cus_[A-Za-z0-9]{6,64}$' or coalesce(target_checkout_id, '') !~ '^cs_[A-Za-z0-9_]{6,200}$' then raise exception 'The Stripe references are not usable.'; end if;

  select k.* into c from public.clients k join public.client_pay_codes p on p.client_id = k.id
   where p.code = right(coalesce(target_pay_code, ''), 32) and public.nxq_client_pay_code(k.id) = target_pay_code for update of k;
  if found then
    select * into mine from public.billing_provider_customer_links where provider_key = 'stripe' and client_id = c.id;
    if mine.status = 'active' and mine.provider_customer_id = target_customer_id then
      return jsonb_build_object('outcome', 'connected', 'client_id', c.id, 'already', true);
    end if;
  end if;

  if c.id is null then problem := 'unknown'; words := 'Somebody paid through a plan''s payment link, but the payment does not say which client it is for.';
  elsif c.qa_only or c.cancelled_at is not null or c.billing_status::text = 'cancelled' or c.status::text in ('denied', 'archived', 'dormant') then
    problem := 'client_closed'; words := 'This client is cancelled or closed, but a new monthly payment was started for them.';
  elsif mine.status = 'active' then problem := 'second_subscription'; words := 'This client already pays every month and has now started a second monthly payment. They may be charged twice.';
  elsif exists (select 1 from public.billing_provider_customer_links l where l.provider_key = 'stripe' and l.provider_customer_id = target_customer_id and l.client_id <> c.id) then
    problem := 'customer_taken'; words := 'The Stripe customer who paid already belongs to a different client.';
  elsif upper(coalesce(target_currency, '')) <> 'USD' or target_net_amount is null or c.monthly_price is null or c.monthly_price <= 0 or target_net_amount <> c.monthly_price then
    problem := 'amount'; words := 'The amount paid (without tax) is not the price of this client''s plan.';
  end if;

  if problem is not null then
    -- Stripe repeats a message until it is answered: one open item per payment page.
    if not exists (select 1 from public.automation_escalations where escalation_type = 'plan_payment_needs_look' and details->>'checkout_id' = target_checkout_id) then
      insert into public.automation_escalations(client_id, escalation_type, severity, title, summary, details)
      values (c.id, 'plan_payment_needs_look', 'high', 'A plan payment needs a look',
        words || ' Nothing was switched on. Look the payment up in Stripe, then either connect the Stripe customer to the client on your Billing page or refund it.',
        jsonb_build_object('reason', problem, 'checkout_id', target_checkout_id, 'customer_id', target_customer_id, 'net_amount', target_net_amount, 'currency', upper(target_currency)));
    end if;
    return jsonb_build_object('outcome', 'needs_look', 'reason', problem);
  end if;

  if mine.id is not null then
    update public.billing_provider_customer_links set provider_customer_id = target_customer_id, status = 'active', verified_at = now(), updated_at = now(),
      metadata = metadata || jsonb_build_object('connected_by', 'plan_checkout') where id = mine.id;
  else
    insert into public.billing_provider_customer_links(provider_key, provider_customer_id, client_id, status, verified_at, metadata)
    values ('stripe', target_customer_id, c.id, 'active', now(), jsonb_build_object('connected_by', 'plan_checkout'));
  end if;
  insert into public.automation_audit_log(client_id, event_type, actor_type, details)
  values (c.id, 'stripe_customer_connected_by_payment', 'backend', jsonb_build_object('customer_hint', right(target_customer_id, 4), 'checkout_id', target_checkout_id, 'previous_billing_status', c.billing_status));
  return jsonb_build_object('outcome', 'connected', 'client_id', c.id, 'already', false);
end;
$$;
revoke all on function public.nxq_connect_paying_client(text, text, numeric, text, text) from public, anon, authenticated, service_role;
grant execute on function public.nxq_connect_paying_client(text, text, numeric, text, text) to service_role;

-- 5. Same as migration 176, except for the first part about late payments.
create or replace function public.apply_verified_billing_provider_event(target_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  e public.billing_provider_events%rowtype;
  previous_status text;
  latest_applied_at timestamptz;
  resulting_status text;
begin
  if auth.role()<>'service_role' then raise exception 'Service-role access required.'; end if;
  select * into e from public.billing_provider_events where id=target_event_id for update;
  if not found then raise exception 'Billing event not found.'; end if;
  if e.applied then
    return jsonb_build_object('ok',true,'already_applied',true,'ignored',e.ignored,'ignore_reason',e.ignore_reason,'event_id',e.id);
  end if;

  if e.occurred_at>now()+interval '5 minutes' then raise exception 'Billing event timestamp is too far in the future.'; end if;
  if e.occurred_at<now()-interval '365 days' then raise exception 'Billing event timestamp is outside the accepted history window.'; end if;

  perform 1 from public.clients where id=e.client_id for update;
  if not found then raise exception 'Billing client not found.'; end if;
  select billing_status::text into previous_status from public.clients where id=e.client_id;

  select max(occurred_at) into latest_applied_at
  from public.billing_provider_events
  where client_id=e.client_id
    and provider_key=e.provider_key
    and applied=true
    and ignored=false
    and id<>e.id;

  -- Money that arrived is money, also when its message is late or came in the same second as another one: it is counted, and only the status is left as the newer message set it.
  if latest_applied_at is not null and e.occurred_at<=latest_applied_at and e.event_type='payment_succeeded' then
    if previous_status in ('not_configured','activation_pending') then
      update public.clients set billing_status='active',billing_provider=e.provider_key where id=e.client_id returning billing_status::text into previous_status;
    end if;
    update public.billing_provider_events set applied=true,applied_at=now(),ignored=false,ignore_reason=null,apply_error=null where id=e.id;
    insert into public.automation_audit_log(client_id,event_type,actor_type,details)
    values(e.client_id,'verified_billing_provider_event_applied','backend',jsonb_build_object('provider',e.provider_key,'provider_event_id',e.provider_event_id,'billing_event_type',e.event_type,
      'occurred_at',e.occurred_at,'latest_applied_at',latest_applied_at,'late_payment_counted',true,'resulting_status',previous_status,'auto_freeze',false));
    return jsonb_build_object('ok',true,'event_id',e.id,'event_type',e.event_type,'resulting_status',previous_status,'ignored',false,'late',true,'auto_freeze',false);
  end if;

  if latest_applied_at is not null and e.occurred_at<=latest_applied_at then
    update public.billing_provider_events
    set applied=true,applied_at=now(),ignored=true,ignore_reason='stale_or_out_of_order_event',apply_error=null
    where id=e.id;
    insert into public.automation_audit_log(client_id,event_type,actor_type,details)
    values(e.client_id,'stale_billing_provider_event_ignored','backend',jsonb_build_object(
      'provider',e.provider_key,
      'provider_event_id',e.provider_event_id,
      'billing_event_type',e.event_type,
      'occurred_at',e.occurred_at,
      'latest_applied_at',latest_applied_at,
      'auto_freeze',false
    ));
    return jsonb_build_object('ok',true,'event_id',e.id,'ignored',true,'reason','stale_or_out_of_order_event','latest_applied_at',latest_applied_at);
  end if;

  if e.event_type in ('payment_succeeded','subscription_active') then
    update public.clients
    set billing_status='active',billing_overdue_since=null,billing_frozen_at=null,billing_provider=e.provider_key
    where id=e.client_id;
  elsif e.event_type='payment_failed' then
    update public.clients
    set billing_status=case when billing_status::text in ('cancelled','frozen') then billing_status else 'past_due' end,
        billing_overdue_since=coalesce(billing_overdue_since,e.occurred_at),
        billing_provider=e.provider_key
    where id=e.client_id;
  elsif e.event_type='subscription_cancelled' then
    update public.clients set billing_status='cancelled',billing_provider=e.provider_key where id=e.client_id;
  end if;

  select billing_status::text into resulting_status from public.clients where id=e.client_id;
  update public.billing_provider_events
  set applied=true,applied_at=now(),ignored=false,ignore_reason=null,apply_error=null
  where id=e.id;

  insert into public.automation_audit_log(client_id,event_type,actor_type,details)
  values(e.client_id,'verified_billing_provider_event_applied','backend',jsonb_build_object(
    'provider',e.provider_key,
    'provider_event_id',e.provider_event_id,
    'provider_customer_id',e.provider_customer_id,
    'billing_event_type',e.event_type,
    'previous_status',previous_status,
    'resulting_status',resulting_status,
    'occurred_at',e.occurred_at,
    'auto_freeze',false,
    'auto_unfreeze_on_verified_payment',e.event_type in ('payment_succeeded','subscription_active')
  ));

  return jsonb_build_object(
    'ok',true,
    'event_id',e.id,
    'event_type',e.event_type,
    'previous_status',previous_status,
    'resulting_status',resulting_status,
    'ignored',false,
    'auto_freeze',false
  );
exception when others then
  update public.billing_provider_events set apply_error=left(sqlerrm,2000) where id=target_event_id;
  raise;
end;
$$;

-- Same as migration 336, with the tax on the receipt.
create or replace function public.nxq_notify_provider_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.ignored or coalesce(new.amount, 0) <= 0 or exists (select 1 from public.clients where id = new.client_id and qa_only) then return null; end if;
  if new.event_type = 'payment_succeeded' then
    insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
    values (new.client_id, 'in_app', 'client', 'billing_payment_succeeded', 'Payment received',
      public.nxq_receipt_text(new.amount, new.tax_amount, new.currency, new.occurred_at, new.id), 'high', jsonb_build_object('billing_provider_event_id', new.id));
    perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_payment_received', 'A client paid', 'A client''s payment arrived. The Billing page of your owner pages shows their status.', interval '0');
  elsif new.event_type = 'payment_failed' then
    perform public.record_billing_notification(new.client_id, 'payment_failed', 'provider_event:' || new.id, jsonb_build_object('amount', new.amount));
  end if;
  return null;
exception when others then return null;
end;
$$;

-- Same as migration 338, with the tax.
create or replace function public.current_client_payment_receipts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (select id from public.clients where auth_user_id = auth.uid()),
  by_hand as (
    select r.id, r.client_id, r.amount, r.tax_amount, r.currency, r.provider, r.created_at as paid_at, r.kind, r.paid_until
      from public.payment_records r join me on me.id = r.client_id where lower(r.status) = 'active' and r.amount > 0),
  by_card as (
    -- Verified processor payments. One the owner also recorded by hand in the same days is the same money, so it is shown once.
    select e.id, e.client_id, e.amount, e.tax_amount, coalesce(e.currency, 'USD'), e.provider_key, e.occurred_at, 'plan', null::timestamptz
      from public.billing_provider_events e join me on me.id = e.client_id
     where e.event_type = 'payment_succeeded' and e.applied and not e.ignored and e.amount > 0
       and not exists (select 1 from by_hand h where h.client_id = e.client_id and h.amount = e.amount and h.paid_at between e.occurred_at - interval '5 days' and e.occurred_at + interval '5 days')),
  latest as (select * from by_hand union all select * from by_card order by paid_at desc limit 60)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'tax_amount', tax_amount, 'currency', currency, 'provider', provider, 'paid_at', paid_at, 'kind', kind, 'paid_until', paid_until) order by paid_at desc), '[]'::jsonb) from latest
$$;

-- Same as migration 338, with the pay code. No longer "stable", because it makes the code the first time.
create or replace function public.current_client_payment_options()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype; tier record; s public.plan_payment_settings%rowtype; link text;
begin
  select * into c from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1;
  if not found then raise exception 'Client account not found.'; end if;
  if c.qa_only or c.cancelled_at is not null or c.status::text in ('denied', 'archived', 'dormant')
     or not (c.billing_status::text in ('not_configured', 'activation_pending', 'past_due', 'freeze_review', 'frozen')
             or (c.billing_status::text = 'active' and c.billing_due_at < now() + interval '7 days' and coalesce(c.billing_provider, '') <> 'complimentary' and not public.nxq_client_pays_by_itself(c.id))) then
    return jsonb_build_object('payment_due', false);
  end if;
  select t.tier_key, t.name, t.monthly_price, f.slug into tier from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where t.id = c.product_tier_id;
  select * into s from public.plan_payment_settings;
  if c.billing_status::text in ('not_configured', 'activation_pending') and tier.slug = 'business' and c.monthly_price = tier.monthly_price then
    link := case tier.tier_key when 'starter' then s.starter_url when 'growth' then s.growth_url when 'intelligence' then s.intelligence_url end;
  end if;
  -- With a link the reference is the client's own pay code, so Stripe can tell whose payment it was. "by_itself" is true only after that has really worked once here.
  return jsonb_build_object('payment_due', true, 'amount', c.monthly_price, 'plan_name', tier.name, 'reference', case when link is null then c.client_code else public.nxq_client_pay_code(c.id) end,
    'pay_note', s.pay_note, 'due_at', c.billing_due_at, 'pay_url', link,
    'by_itself', link is not null and exists (select 1 from public.billing_provider_customer_links l where l.provider_key = 'stripe' and l.metadata->>'connected_by' = 'plan_checkout'));
end;
$$;

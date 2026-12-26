-- 336 (promoted from draft 55, owner yes; NOT applied until the guarded staging run). Four basics a first paying client needs (owner chose "the four that hurt most" on 2026-12-25). Additive: two trigger functions are replaced,
-- one column, one settings table and six small functions are added. Nothing here sends an email, charges anyone or talks to an outside service.
--
--  1. Contact forms and visit counting stay on while a live site is being updated. Before: every update paused them until the new version was out, and a failed update left them off.
--  2. The owner is told when someone signs up, says they paid, writes, asks to cancel, sends their setup or asks for another plan.
--  3. The client is told when the team answers, needs one more detail, or received their payment by hand. (Which notices also become emails is decided in
--     supabase/functions/_shared/notification-email.ts, with fixed wording; the owner's email switch still rules everything.)
--  4. How to pay: the owner saves one Stripe payment link per plan plus a short note, the client sees their own price and link, and gets a receipt for every payment.
--
-- Template names that start with "account_" pass the send guard of migration 246 before a client is approved, which is exactly when most of these happen.
-- Every notice function swallows its own errors: a signup, a message or a payment must never fail because of its notice.
-- Test: 336_client_basics.test.sql. Rollback: put back the two sync_* functions from their last migrations and drop what is listed under 2 to 4.

-- 1. ---------------------------------------------------------------------------------------------------------------------------------------------------------
create or replace function public.nxq_site_stays_live(production_url text, deployment_status text)
returns boolean
language sql
immutable
set search_path = public
as $$ select coalesce(production_url like 'https://%' and deployment_status in ('building', 'failed', 'ready'), false) $$;
revoke all on function public.nxq_site_stays_live(text, text) from public, anon, authenticated, service_role;

create or replace function public.sync_business_lead_origin_from_deployment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
  origin_value text;
begin
  select client_id into client_uuid from public.projects where id=new.project_id;
  if client_uuid is null then return new; end if;

  if new.last_deployment_status='published' and new.production_url like 'https://%' then
    origin_value:=substring(new.production_url from '^(https://[^/]+)');
    if nullif(origin_value,'') is not null then
      update public.business_lead_forms
      set allowed_origins=array[origin_value],status='active',updated_at=now()
      where project_id=new.project_id and client_id=client_uuid and status<>'retired';
    end if;
  else
    -- An update of a site that is already out keeps the old version online, so its form keeps working. A form with no address yet was never live.
    update public.business_lead_forms set status='paused',updated_at=now()
    where project_id=new.project_id and client_id=client_uuid and status='active'
      and not (public.nxq_site_stays_live(new.production_url,new.last_deployment_status) and cardinality(allowed_origins)>0);
  end if;
  return new;
end;
$$;

create or replace function public.sync_business_analytics_origin_from_deployment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare client_uuid uuid;origin_value text;advanced_access jsonb;
begin
  select client_id into client_uuid from public.projects where id=new.project_id;if client_uuid is null then return new;end if;
  if public.nxq_site_stays_live(new.production_url,new.last_deployment_status)
     and exists(select 1 from public.website_analytics_profiles p where p.project_id=new.project_id and p.client_id=client_uuid and cardinality(p.allowed_origins)>0) then
    return new; -- the old version is still online: keep counting its visits
  end if;
  advanced_access:=public.client_feature_access(client_uuid,'advanced_analytics');
  if new.last_deployment_status='published' and new.production_url like 'https://%' then
    origin_value:=substring(new.production_url from '^(https://[^/]+)');
    update public.website_analytics_profiles set allowed_origins=case when origin_value is null then '{}'::text[] else array[origin_value] end,status=case when origin_value is not null and coalesce((advanced_access->>'allowed')::boolean,false) then 'enabled' else 'disabled' end,updated_at=now() where project_id=new.project_id and client_id=client_uuid;
  else
    update public.website_analytics_profiles set status=case when coalesce((advanced_access->>'allowed')::boolean,false) then 'paused' else 'disabled' end,allowed_origins='{}'::text[],updated_at=now() where project_id=new.project_id and client_id=client_uuid;
  end if;
  return new;
end;
$$;

-- Forms an earlier update left paused although their site is online. A paused, cancelled or unpaid client is left alone.
update public.business_lead_forms f set status='active',updated_at=now()
from public.project_deployment_configs d, public.clients c
where d.project_id=f.project_id and c.id=f.client_id and f.status='paused' and cardinality(f.allowed_origins)>0
  and public.nxq_site_stays_live(d.production_url,d.last_deployment_status)
  and c.billing_status::text in ('active','past_due') and c.paused_at is null and c.cancelled_at is null and c.pipeline_stopped_at is null;

-- 2 and 3. ---------------------------------------------------------------------------------------------------------------------------------------------------
-- One notice, at most once per client, kind and quiet time. The words never hold what a stranger typed, except the business name in the owner's own portal row.
create or replace function public.nxq_account_notice(target_client_id uuid, target_recipient text, target_template text, target_subject text, target_body text, quiet_time interval)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.clients where id = target_client_id and qa_only) then return; end if;
  if exists (select 1 from public.notification_deliveries n
              where n.client_id = target_client_id and n.template_key = target_template and n.channel = 'in_app' and n.created_at > now() - quiet_time) then return; end if;
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority)
  values (target_client_id, 'in_app', target_recipient, target_template, target_subject, target_body, 'high');
end;
$$;
revoke all on function public.nxq_account_notice(uuid, text, text, text, text, interval) from public, anon, authenticated, service_role;

create or replace function public.nxq_notify_new_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A flood of fake signups must not become a flood of emails: at most ten of these an hour.
  if (select count(*) from public.notification_deliveries where template_key = 'account_owner_new_signup' and channel = 'in_app' and created_at > now() - interval '1 hour') < 10 then
    perform public.nxq_account_notice(new.id, 'owner', 'account_owner_new_signup', 'New signup', coalesce(new.business_name, 'A business') || ' made an account.', interval '1 day');
  end if;
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_new_signup() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_new_signup on public.clients;
create trigger nxq_notify_new_signup after insert on public.clients for each row execute function public.nxq_notify_new_signup();

create or replace function public.nxq_notify_client_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text := coalesce((select business_name from public.clients where id = new.client_id), 'A client');
begin
  if new.client_id is null then return null; end if;
  if new.sender_type::text = 'client' then
    if new.message like '[Activation request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_client_paid', 'A client says they paid', who || ' says they paid. Check the payment, then mark it received on your Billing page.', interval '1 hour');
    elsif new.message like '[Payment request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_payment_link', 'A client wants to pay', who || ' asked how to pay for their plan.', interval '1 hour');
    elsif new.message like '[Cancellation request]%' then
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_cancel_request', 'A client asked to cancel', who || ' asked to cancel their plan.', interval '1 hour');
    else
      perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_client_message', 'New client message', who || ' sent a message.', interval '15 minutes');
    end if;
  elsif new.sender_type::text = 'owner' then
    if new.message like public.brand_company_name() || ' needs more setup information%' then
      perform public.nxq_account_notice(new.client_id, 'client', 'account_more_info_needed', 'One more detail needed', public.brand_company_name() || ' needs one more detail before your website can be built. The question is at the top of your portal.', interval '1 minute');
    else
      perform public.nxq_account_notice(new.client_id, 'client', 'account_team_message', 'New message from the team', 'The ' || public.brand_company_name() || ' team wrote to you. Read it under Messages in your portal.', interval '15 minutes');
    end if;
  end if;
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_client_message() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_client_message on public.client_messages;
create trigger nxq_notify_client_message after insert on public.client_messages for each row execute function public.nxq_notify_client_message();

create or replace function public.nxq_notify_owner_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare who text := coalesce((select business_name from public.clients where id = new.client_id), 'A client');
begin
  if new.client_id is null or new.status::text <> 'pending' then return null; end if;
  if new.request_type = 'website_setup_review' then
    perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_setup_sent', 'A website setup is waiting for you', who || ' sent their website setup. The build starts when you approve it.', interval '1 minute');
  elsif new.request_type = 'client_plan_change' then
    perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_plan_change', 'A client wants another plan', who || ' asked to change their plan.', interval '1 minute');
  end if;
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_owner_decision() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_owner_decision on public.owner_approval_requests;
create trigger nxq_notify_owner_decision after insert on public.owner_approval_requests for each row execute function public.nxq_notify_owner_decision();

create or replace function public.nxq_money_text(amount numeric, currency text)
returns text
language sql
immutable
set search_path = public
as $$ select case when upper(coalesce(currency, 'USD')) = 'USD' then '$' else upper(currency) || ' ' end || to_char(amount, 'FM999999990.00') $$;
revoke all on function public.nxq_money_text(numeric, text) from public, anon, authenticated, service_role;

-- One sentence for every receipt notice and email: how much, how much of it was sales tax, the day, and the receipt number shown in the portal.
create or replace function public.nxq_receipt_text(paid numeric, tax numeric, currency text, paid_at timestamptz, receipt_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select public.brand_company_name() || ' received your payment of ' || public.nxq_money_text(paid, currency) || ' on ' || to_char(paid_at at time zone 'America/Los_Angeles', 'FMMonth FMDD, YYYY')
    || case when coalesce(tax, 0) > 0 then ' (' || public.nxq_money_text(paid - tax, currency) || ' plus ' || public.nxq_money_text(tax, currency) || ' sales tax)' else '' end
    || '. Your receipt number is R-' || upper(left(replace(receipt_id::text, '-', ''), 8)) || '. You can open and print the receipt on the Billing page of your portal.'
$$;
revoke all on function public.nxq_receipt_text(numeric, numeric, text, timestamptz, uuid) from public, anon, authenticated, service_role;

create or replace function public.nxq_notify_manual_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only money recorded by hand: payments a processor confirmed are announced by nxq_notify_provider_payment() below.
  if new.client_id is null or new.provider <> 'manual' or lower(new.status) <> 'active' or coalesce(new.amount, 0) <= 0 then return null; end if;
  if exists (select 1 from public.clients where id = new.client_id and qa_only) then return null; end if;
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
  values (new.client_id, 'in_app', 'client', 'billing_payment_succeeded', 'Payment received',
    public.nxq_receipt_text(new.amount, new.tax_amount, new.currency, new.created_at, new.id), 'high', jsonb_build_object('payment_record_id', new.id));
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_manual_payment() from public, anon, authenticated, service_role;

drop trigger if exists nxq_notify_manual_payment on public.payment_records;
create trigger nxq_notify_manual_payment after insert on public.payment_records for each row execute function public.nxq_notify_manual_payment();

-- A payment that Stripe confirmed used to switch billing on without telling anyone. Now the client gets their receipt and the owner hears that money came in;
-- a payment that failed is told to the client. Runs only when a verified event is applied for the first time.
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
      public.nxq_receipt_text(new.amount, 0, new.currency, new.occurred_at, new.id), 'high', jsonb_build_object('billing_provider_event_id', new.id));
    perform public.nxq_account_notice(new.client_id, 'owner', 'account_owner_payment_received', 'A client paid', 'A client''s payment arrived. The Billing page of your owner pages shows their status.', interval '0');
  elsif new.event_type = 'payment_failed' then
    perform public.record_billing_notification(new.client_id, 'payment_failed', 'provider_event:' || new.id, jsonb_build_object('amount', new.amount));
  end if;
  return null;
exception when others then return null;
end;
$$;
revoke all on function public.nxq_notify_provider_payment() from public, anon, authenticated, service_role;
drop trigger if exists nxq_notify_provider_payment on public.billing_provider_events;
create trigger nxq_notify_provider_payment after update of applied on public.billing_provider_events for each row when (new.applied and not old.applied) execute function public.nxq_notify_provider_payment();

-- 4. ---------------------------------------------------------------------------------------------------------------------------------------------------------
create table if not exists public.plan_payment_settings (
  singleton boolean primary key default true check (singleton),
  starter_url text check (starter_url ~ '^https://buy\.stripe\.com/[A-Za-z0-9_]{6,120}$'),
  growth_url text check (growth_url ~ '^https://buy\.stripe\.com/[A-Za-z0-9_]{6,120}$'),
  intelligence_url text check (intelligence_url ~ '^https://buy\.stripe\.com/[A-Za-z0-9_]{6,120}$'),
  pay_note text check (length(pay_note) <= 400 and pay_note !~ '[<>]'),
  updated_at timestamptz not null default now()
);
insert into public.plan_payment_settings(singleton) values (true) on conflict do nothing;
alter table public.plan_payment_settings enable row level security;
revoke all on table public.plan_payment_settings from public, anon, authenticated;

create or replace function public.owner_plan_payment_settings(new_settings jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if new_settings is not null then
    update public.plan_payment_settings set
      starter_url = nullif(btrim(new_settings->>'starter_url'), ''), growth_url = nullif(btrim(new_settings->>'growth_url'), ''),
      intelligence_url = nullif(btrim(new_settings->>'intelligence_url'), ''), pay_note = nullif(btrim(new_settings->>'pay_note'), ''), updated_at = now();
  end if;
  return (select jsonb_build_object('starter_url', starter_url, 'growth_url', growth_url, 'intelligence_url', intelligence_url, 'pay_note', pay_note) from public.plan_payment_settings);
exception when check_violation then
  raise exception 'Use a Stripe payment link that starts with https://buy.stripe.com/, and a note of at most 400 characters without < or >.';
end;
$$;
revoke all on function public.owner_plan_payment_settings(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_plan_payment_settings(jsonb) to authenticated;

create or replace function public.current_client_payment_options()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare c public.clients%rowtype; tier record; s public.plan_payment_settings%rowtype;
begin
  select * into c from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1;
  if not found then raise exception 'Client account not found.'; end if;
  if c.qa_only or c.cancelled_at is not null or c.status::text in ('denied', 'archived', 'dormant')
     or c.billing_status::text not in ('not_configured', 'activation_pending', 'past_due', 'freeze_review', 'frozen') then
    return jsonb_build_object('payment_due', false);
  end if;
  select t.tier_key, t.name, t.monthly_price, f.slug into tier from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where t.id = c.product_tier_id;
  select * into s from public.plan_payment_settings;
  return jsonb_build_object('payment_due', true, 'amount', c.monthly_price, 'plan_name', tier.name, 'reference', c.client_code, 'pay_note', s.pay_note,
    -- A link has its price built in, so it is offered only to a website client who pays exactly the listed price. It also starts a new monthly payment,
    -- so a client who paid before (past due or paused) never gets it: they would be charged twice a month. They ask for a link instead.
    'pay_url', case when c.billing_status::text in ('not_configured', 'activation_pending') and tier.slug = 'business' and c.monthly_price = tier.monthly_price then
      case tier.tier_key when 'starter' then s.starter_url when 'growth' then s.growth_url when 'intelligence' then s.intelligence_url end end);
end;
$$;
revoke all on function public.current_client_payment_options() from public, anon, authenticated, service_role;
grant execute on function public.current_client_payment_options() to authenticated;

alter table public.payment_records add column if not exists tax_amount numeric not null default 0;
alter table public.payment_records drop constraint if exists payment_records_tax_within_amount;
alter table public.payment_records add constraint payment_records_tax_within_amount check (tax_amount = 0 or (tax_amount > 0 and tax_amount < amount));

-- The amount of a payment is everything that arrived; this says how much of it was sales tax, so the receipt can show it.
create or replace function public.owner_set_payment_tax(target_payment_id uuid, target_tax_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if target_tax_amount is null or target_tax_amount < 0 or target_tax_amount <> round(target_tax_amount, 2) then raise exception 'The tax must be 0 or more, with no more than two decimals.'; end if;
  update public.payment_records set tax_amount = target_tax_amount where id = target_payment_id and provider = 'manual' and (target_tax_amount = 0 or target_tax_amount < amount);
  if not found then raise exception 'The tax must be less than the payment, and the payment must be one recorded by hand.'; end if;
  -- The notice was written a moment ago without the tax. Correct it while it has not been sent yet.
  update public.notification_deliveries n set body = public.nxq_receipt_text(p.amount, p.tax_amount, p.currency, p.created_at, p.id)
    from public.payment_records p where p.id = target_payment_id and n.client_id = p.client_id and n.template_key = 'billing_payment_succeeded' and n.status = 'queued' and n.metadata->>'payment_record_id' = p.id::text;
  return jsonb_build_object('success', true);
end;
$$;
revoke all on function public.owner_set_payment_tax(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.owner_set_payment_tax(uuid, numeric) to authenticated;

create or replace function public.current_client_payment_receipts()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (select id from public.clients where auth_user_id = auth.uid()),
  by_hand as (
    select r.id, r.client_id, r.amount, r.tax_amount, r.currency, r.provider, r.created_at as paid_at
      from public.payment_records r join me on me.id = r.client_id where lower(r.status) = 'active' and r.amount > 0),
  by_card as (
    -- Verified processor payments. One the owner also recorded by hand in the same days is the same money, so it is shown once.
    select e.id, e.client_id, e.amount, 0::numeric, coalesce(e.currency, 'USD'), e.provider_key, e.occurred_at
      from public.billing_provider_events e join me on me.id = e.client_id
     where e.event_type = 'payment_succeeded' and e.applied and not e.ignored and e.amount > 0
       and not exists (select 1 from by_hand h where h.client_id = e.client_id and h.amount = e.amount and h.paid_at between e.occurred_at - interval '5 days' and e.occurred_at + interval '5 days')),
  latest as (select * from by_hand union all select * from by_card order by paid_at desc limit 60)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'tax_amount', tax_amount, 'currency', currency, 'provider', provider, 'paid_at', paid_at) order by paid_at desc), '[]'::jsonb) from latest
$$;
revoke all on function public.current_client_payment_receipts() from public, anon, authenticated, service_role;
grant execute on function public.current_client_payment_receipts() to authenticated;

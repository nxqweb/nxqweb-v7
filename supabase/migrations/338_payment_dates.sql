-- 338 (promoted from draft 69, owner yes; NOT applied until the guarded staging run). Needs drafts 55 (receipts and notices) and 68 (plan changes) first, and migration 333. The new emails need dispatch-notifications deployed.
-- Until now nothing knew when a client pays next: the "next payment" on the client's own pages stayed empty, nobody was reminded, and a second payment by hand for a client
-- who was not late was refused. Now:
--   1. Every monthly payment, by hand or confirmed by Stripe, moves the next payment date on by the months it covers. One-time payments never do.
--   2. owner_record_payment() saves any payment, once, however often the button is pressed: a first one, the next month, a late one, or a one-time amount for a plan change.
--   3. Once a day: a reminder three days before the date, one on the date, and after five days without a payment the client is marked late. That starts the fourteen days that
--      already existed; stopping a client's service stays the owner's own decision. A client who pays by card through Stripe is never reminded, only the owner is told when no
--      payment was seen.
-- Nothing here charges anyone. Clients who are active today have no date until their next payment is recorded or the owner sets one, so nobody becomes late because of this update.
do $$ begin
  if to_regprocedure('public.nxq_receipt_text(numeric,numeric,text,timestamptz,uuid)') is null then raise exception 'Apply draft 55 (client basics) first.'; end if;
  if to_regprocedure('public.nxq_after_plan_change_decision()') is null then raise exception 'Apply draft 68 (plan changes) first.'; end if;
end $$;

alter table public.payment_records add column if not exists kind text not null default 'plan';
alter table public.payment_records add column if not exists months_covered smallint not null default 1;
alter table public.payment_records add column if not exists paid_until timestamptz;
alter table public.payment_records add column if not exists plan_change_request_id uuid references public.client_plan_change_requests(id) on delete set null;
alter table public.payment_records drop constraint if exists payment_records_kind_known;
alter table public.payment_records add constraint payment_records_kind_known check (kind in ('plan', 'one_time') and months_covered between 1 and 12);
create index if not exists payment_records_plan_change_idx on public.payment_records(plan_change_request_id) where plan_change_request_id is not null;
alter table public.clients add column if not exists billing_auto_pay boolean not null default false;
comment on column public.clients.billing_auto_pay is 'The client pays by itself every month (a Stripe payment link), so no payment reminder is ever sent to them.';

-- 1. ---------------------------------------------------------------------------------------------------------------------------------------------------------
-- The same day of the month, so many months later. Days 29 to 31 become the first of the next month, so the date never creeps. 20:00 UTC is the same day everywhere in the US.
create or replace function public.nxq_due_day(from_time timestamptz, months integer)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  with d as (select (from_time at time zone 'America/Los_Angeles')::date as day)
  select ((case when extract(day from day) > 28 then (date_trunc('month', day) + interval '1 month')::date else day end + make_interval(months => months))::date + time '20:00') at time zone 'UTC' from d
$$;
revoke all on function public.nxq_due_day(timestamptz, integer) from public, anon, authenticated, service_role;

-- Paid early or up to a month late: the date moves on from the old date. After a longer gap (or with no date yet) it starts again on the day they paid.
create or replace function public.nxq_move_due_date(target_client_id uuid, paid_at timestamptz, months integer)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare old_due timestamptz; new_due timestamptz;
begin
  select billing_due_at into old_due from public.clients where id = target_client_id for update;
  new_due := public.nxq_due_day(case when old_due is not null and paid_at < old_due + interval '1 month' then old_due else paid_at end, months);
  update public.clients set billing_due_at = new_due, updated_at = now() where id = target_client_id;
  return new_due;
end;
$$;
revoke all on function public.nxq_move_due_date(uuid, timestamptz, integer) from public, anon, authenticated, service_role;

create or replace function public.nxq_payment_moves_due_date()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare until_when timestamptz;
begin
  if new.client_id is null or new.kind <> 'plan' or lower(new.status) <> 'active' or coalesce(new.amount, 0) <= 0 then return null; end if;
  -- The same money that Stripe already confirmed in these days has moved the date before.
  if new.provider = 'manual' and exists (select 1 from public.billing_provider_events e where e.client_id = new.client_id and e.event_type = 'payment_succeeded' and e.applied and not e.ignored
       and e.amount = new.amount and e.occurred_at between new.created_at - interval '5 days' and new.created_at + interval '5 days') then return null; end if;
  until_when := public.nxq_move_due_date(new.client_id, new.created_at, new.months_covered);
  update public.payment_records set paid_until = until_when where id = new.id;
  return null;
end;
$$;
revoke all on function public.nxq_payment_moves_due_date() from public, anon, authenticated, service_role;
drop trigger if exists nxq_payment_moves_due_date on public.payment_records;
create trigger nxq_payment_moves_due_date after insert on public.payment_records for each row execute function public.nxq_payment_moves_due_date();

create or replace function public.nxq_confirmed_payment_moves_due_date()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare price numeric;
begin
  if new.ignored or new.event_type <> 'payment_succeeded' or coalesce(new.amount, 0) <= 0 then return null; end if;
  select monthly_price into price from public.clients where id = new.client_id and not qa_only;
  -- A small extra amount (a plan change, say) is not a month of the plan.
  if not found or new.amount < coalesce(price, 0) / 2 then return null; end if;
  update public.clients set billing_auto_pay = true where id = new.client_id and not billing_auto_pay;
  if exists (select 1 from public.payment_records r where r.client_id = new.client_id and r.provider = 'manual' and r.kind = 'plan' and lower(r.status) = 'active' and r.amount = new.amount
       and r.created_at between new.occurred_at - interval '5 days' and new.occurred_at + interval '5 days') then return null; end if;
  perform public.nxq_move_due_date(new.client_id, new.occurred_at, 1);
  return null;
exception when others then return null; -- a date can never undo a payment that Stripe confirmed
end;
$$;
revoke all on function public.nxq_confirmed_payment_moves_due_date() from public, anon, authenticated, service_role;
drop trigger if exists nxq_confirmed_payment_moves_due_date on public.billing_provider_events;
create trigger nxq_confirmed_payment_moves_due_date after update of applied on public.billing_provider_events for each row when (new.applied and not old.applied) execute function public.nxq_confirmed_payment_moves_due_date();

-- Same as before, except that a one-time payment does not switch the monthly plan on and does not clear a late month.
create or replace function public.sync_client_billing_from_payment_record()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.client_id is null or new.kind = 'one_time' then
    return new;
  end if;
  if lower(new.status) = 'active' then
    update public.clients set billing_status = 'active', billing_provider = new.provider, billing_overdue_since = null, billing_frozen_at = null, billing_updated_at = now(), updated_at = now()
     where id = new.client_id;
  elsif lower(new.status) in ('overdue', 'past_due') then
    update public.clients set billing_status = 'past_due', billing_provider = new.provider, billing_overdue_since = coalesce(billing_overdue_since, now()), billing_updated_at = now(), updated_at = now()
     where id = new.client_id;
  elsif lower(new.status) = 'cancelled' then
    update public.clients set billing_status = 'cancelled', billing_provider = new.provider, billing_overdue_since = null, billing_updated_at = now(), updated_at = now()
     where id = new.client_id;
  end if;
  return new;
end;
$$;

-- Same as before, except that the date is handed to the automatic charger only when a processor is really connected. Without that, every client who pays by hand would become
-- an hourly "no processor is connected" case on their payment day.
create or replace function public.sync_client_billing_subscription()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.qa_only, false) then
    return new;
  end if;
  insert into public.billing_subscriptions (client_id, provider, amount, currency, next_charge_at, processor_connected, automation_enabled)
  values (new.id, coalesce(nullif(new.billing_provider, ''), 'manual'), greatest(coalesce(new.monthly_price, 0), 0), 'USD', null, false, true)
  on conflict (client_id) do update
  set amount = greatest(coalesce(excluded.amount, 0), 0),
      provider = case when public.billing_subscriptions.processor_connected then public.billing_subscriptions.provider else excluded.provider end,
      next_charge_at = case when public.billing_subscriptions.processor_connected then coalesce(new.billing_due_at, public.billing_subscriptions.next_charge_at) else public.billing_subscriptions.next_charge_at end,
      updated_at = now();
  return new;
end;
$$;

-- 2. ---------------------------------------------------------------------------------------------------------------------------------------------------------
create or replace function public.owner_record_payment(
  target_client_id uuid, payment_key uuid, payment_amount numeric, payment_method text, payment_tax numeric default 0, payment_months integer default 1,
  payment_reference text default null, one_time_for_plan_change uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.clients%rowtype;
  saved public.payment_records%rowtype;
  reference_value text := nullif(btrim(coalesce(payment_reference, '')), '');
  tax_value numeric := coalesce(payment_tax, 0);
  one_time boolean := one_time_for_plan_change is not null;
  words text;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if payment_key is null then raise exception 'The payment needs its own key.'; end if;
  if payment_amount is null or not (payment_amount > 0 and payment_amount <= 100000) or payment_amount <> round(payment_amount, 2) then
    raise exception 'The amount must be more than 0 and at most 100,000, with no more than two decimals.';
  end if;
  if tax_value < 0 or tax_value <> round(tax_value, 2) or (tax_value > 0 and tax_value >= payment_amount) then raise exception 'The tax must be less than the payment, with no more than two decimals.'; end if;
  if payment_months is null or payment_months not between 1 and 12 then raise exception 'A payment covers 1 to 12 months.'; end if;
  if payment_method is null or payment_method <> all (array['Bank transfer','Zelle','Venmo','PayPal','Cash','Check','Card (taken by hand)','Stripe payment link','Other']) then raise exception 'Choose how the money arrived.'; end if;
  if length(reference_value) > 80 or reference_value ~ '[<>[:cntrl:]]' then raise exception 'The reference must be plain text of at most 80 characters.'; end if;

  select * into c from public.clients where id = target_client_id for update;
  if not found then raise exception 'Client not found.'; end if;
  if c.qa_only then raise exception 'QA-only clients are permanently non-billable.'; end if;

  select * into saved from public.payment_records where client_id = c.id and external_payment_id = 'by-hand:' || payment_key;
  if found then return jsonb_build_object('success', true, 'already_applied', true, 'payment_record_id', saved.id, 'next_payment_at', c.billing_due_at); end if;

  if one_time then
    if not exists (select 1 from public.client_plan_change_requests r where r.id = one_time_for_plan_change and r.client_id = c.id and r.status = 'completed' and r.one_time_change_fee > 0) then
      raise exception 'This client has no such one-time amount.';
    end if;
    if exists (select 1 from public.payment_records r where r.plan_change_request_id = one_time_for_plan_change and lower(r.status) = 'active') then raise exception 'This one-time amount is already marked as paid.'; end if;
  else
    if c.cancelled_at is not null or c.billing_status = 'cancelled' then raise exception 'This client is cancelled. Bring them back first, then record the payment.'; end if;
  end if;

  words := case when one_time then 'One-time payment for a plan change' when c.billing_status in ('not_configured', 'activation_pending') then 'First payment' else 'Monthly payment' end
    || ' received via ' || payment_method || coalesce(' (ref: ' || reference_value || ')', '') || '. Recorded by hand, nothing was charged here.';
  if not one_time then
    if c.billing_status in ('not_configured', 'activation_pending') then perform public.owner_set_client_billing_state(c.id, 'active', 'manual', words); end if;
    update public.clients set billing_auto_pay = (payment_method = 'Stripe payment link') where id = c.id;
  end if;

  insert into public.payment_records (client_id, provider, status, amount, tax_amount, currency, external_payment_id, note, kind, months_covered, plan_change_request_id)
  values (c.id, 'manual', 'active', payment_amount, tax_value, 'USD', 'by-hand:' || payment_key, words, case when one_time then 'one_time' else 'plan' end, payment_months, one_time_for_plan_change)
  returning * into saved;
  insert into public.activity_logs (client_id, actor_type, action, details)
  values (c.id, 'owner', 'payment_recorded_by_owner', jsonb_build_object('payment_record_id', saved.id, 'amount', payment_amount, 'kind', saved.kind, 'months_covered', payment_months,
    'previous_billing_status', c.billing_status, 'real_charge_processed', false));
  select * into c from public.clients where id = target_client_id;
  return jsonb_build_object('success', true, 'already_applied', false, 'payment_record_id', saved.id, 'billing_status', c.billing_status, 'next_payment_at', c.billing_due_at);
end;
$$;
revoke all on function public.owner_record_payment(uuid, uuid, numeric, text, numeric, integer, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.owner_record_payment(uuid, uuid, numeric, text, numeric, integer, text, uuid) to authenticated;

-- A client pays by themselves when the owner said so, when their Stripe customer is linked, or when a processor is connected.
create or replace function public.nxq_client_pays_by_itself(target_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.clients c where c.id = target_client_id and c.billing_auto_pay)
      or exists (select 1 from public.billing_provider_customer_links l where l.client_id = target_client_id and l.status = 'active')
      or exists (select 1 from public.billing_subscriptions s where s.client_id = target_client_id and s.processor_connected)
$$;
revoke all on function public.nxq_client_pays_by_itself(uuid) from public, anon, authenticated, service_role;

-- One-time amounts of approved plan changes that nobody has marked as paid.
create or replace function public.nxq_open_one_time_amounts(target_client_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'amount', r.one_time_change_fee, 'plan_name', t.name, 'since', r.resolved_at) order by r.resolved_at), '[]'::jsonb)
    from public.client_plan_change_requests r left join public.product_family_tiers t on t.id = r.requested_product_tier_id
   where r.client_id = target_client_id and r.status = 'completed' and r.one_time_change_fee > 0
     and not exists (select 1 from public.payment_records p where p.plan_change_request_id = r.id and lower(p.status) = 'active')
$$;
revoke all on function public.nxq_open_one_time_amounts(uuid) from public, anon, authenticated, service_role;

create or replace function public.owner_payment_dates()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('client_id', c.id, 'business_name', c.business_name, 'monthly_price', c.monthly_price, 'billing_status', c.billing_status,
      'next_payment_at', c.billing_due_at, 'pays_by_itself', public.nxq_client_pays_by_itself(c.id), 'last_paid_at', (
        select max(paid.at) from (select max(p.created_at) as at from public.payment_records p where p.client_id = c.id and p.kind = 'plan' and lower(p.status) = 'active' and p.amount > 0
          union all select max(e.occurred_at) from public.billing_provider_events e where e.client_id = c.id and e.event_type = 'payment_succeeded' and e.applied and not e.ignored) paid),
      'one_time', public.nxq_open_one_time_amounts(c.id)) order by c.billing_due_at nulls last, c.business_name)
    from public.clients c
   where not c.qa_only and c.cancelled_at is null and c.billing_status::text in ('active', 'past_due', 'freeze_review', 'frozen') and coalesce(c.billing_provider, '') <> 'complimentary' and coalesce(c.monthly_price, 0) > 0), '[]'::jsonb);
end;
$$;
revoke all on function public.owner_payment_dates() from public, anon, authenticated, service_role;
grant execute on function public.owner_payment_dates() to authenticated;

create or replace function public.owner_set_next_payment(target_client_id uuid, next_payment_on date, client_pays_by_itself boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.clients%rowtype; new_due timestamptz := (next_payment_on + time '20:00') at time zone 'UTC';
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if client_pays_by_itself is null then raise exception 'Say if the client pays by themselves.'; end if;
  if next_payment_on is not null and next_payment_on not between current_date - 1 and current_date + 400 then raise exception 'Choose a day from today to about a year from now, or no day.'; end if;
  select * into c from public.clients where id = target_client_id for update;
  if not found then raise exception 'Client not found.'; end if;
  if c.qa_only then raise exception 'QA-only clients are permanently non-billable.'; end if;
  update public.clients set billing_due_at = new_due, billing_auto_pay = client_pays_by_itself, updated_at = now() where id = c.id;
  insert into public.activity_logs (client_id, actor_type, action, details)
  values (c.id, 'owner', 'next_payment_date_set', jsonb_build_object('from', c.billing_due_at, 'to', new_due, 'pays_by_itself', client_pays_by_itself));
  return jsonb_build_object('success', true, 'next_payment_at', new_due);
end;
$$;
revoke all on function public.owner_set_next_payment(uuid, date, boolean) from public, anon, authenticated, service_role;
grant execute on function public.owner_set_next_payment(uuid, date, boolean) to authenticated;

create or replace function public.current_client_next_payment()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare c public.clients%rowtype;
begin
  select * into c from public.clients where auth_user_id = auth.uid() order by created_at desc limit 1;
  if not found then raise exception 'Client account not found.'; end if;
  return jsonb_build_object('next_payment_at', c.billing_due_at, 'pays_by_itself', public.nxq_client_pays_by_itself(c.id), 'one_time', public.nxq_open_one_time_amounts(c.id));
end;
$$;
revoke all on function public.current_client_next_payment() from public, anon, authenticated, service_role;
grant execute on function public.current_client_next_payment() to authenticated;

-- The pay card of draft 55 also shows in the last seven days before the date, and after it, for a client who pays by hand. The plan's Stripe link is still only for a first payment:
-- it starts a monthly card payment, so it would charge a client twice who already pays another way.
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
     or not (c.billing_status::text in ('not_configured', 'activation_pending', 'past_due', 'freeze_review', 'frozen')
             or (c.billing_status::text = 'active' and c.billing_due_at < now() + interval '7 days' and coalesce(c.billing_provider, '') <> 'complimentary' and not public.nxq_client_pays_by_itself(c.id))) then
    return jsonb_build_object('payment_due', false);
  end if;
  select t.tier_key, t.name, t.monthly_price, f.slug into tier from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id where t.id = c.product_tier_id;
  select * into s from public.plan_payment_settings;
  return jsonb_build_object('payment_due', true, 'amount', c.monthly_price, 'plan_name', tier.name, 'reference', c.client_code, 'pay_note', s.pay_note, 'due_at', c.billing_due_at,
    'pay_url', case when c.billing_status::text in ('not_configured', 'activation_pending') and tier.slug = 'business' and c.monthly_price = tier.monthly_price then
      case tier.tier_key when 'starter' then s.starter_url when 'growth' then s.growth_url when 'intelligence' then s.intelligence_url end end);
end;
$$;

-- The receipts of draft 55 with two more facts: what the money was for, and the day the plan is paid until.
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
    select e.id, e.client_id, e.amount, 0::numeric, coalesce(e.currency, 'USD'), e.provider_key, e.occurred_at, 'plan', null::timestamptz
      from public.billing_provider_events e join me on me.id = e.client_id
     where e.event_type = 'payment_succeeded' and e.applied and not e.ignored and e.amount > 0
       and not exists (select 1 from by_hand h where h.client_id = e.client_id and h.amount = e.amount and h.paid_at between e.occurred_at - interval '5 days' and e.occurred_at + interval '5 days')),
  latest as (select * from by_hand union all select * from by_card order by paid_at desc limit 60)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'tax_amount', tax_amount, 'currency', currency, 'provider', provider, 'paid_at', paid_at, 'kind', kind, 'paid_until', paid_until) order by paid_at desc), '[]'::jsonb) from latest
$$;

-- 3. ---------------------------------------------------------------------------------------------------------------------------------------------------------
-- One notice per client, kind and payment date, however often the daily check runs.
create or replace function public.nxq_payment_date_notice(target_client_id uuid, target_recipient text, target_template text, target_subject text, target_body text, notice_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.notification_deliveries where client_id = target_client_id and template_key = target_template and channel = 'in_app' and metadata->>'payment_date_key' = notice_key) then return false; end if;
  insert into public.notification_deliveries(client_id, channel, recipient_kind, template_key, subject, body, priority, metadata)
  values (target_client_id, 'in_app', target_recipient, target_template, target_subject, target_body, 'high', jsonb_build_object('payment_date_key', notice_key));
  return true;
end;
$$;
revoke all on function public.nxq_payment_date_notice(uuid, text, text, text, text, text) from public, anon, authenticated, service_role;

create or replace function public.nxq_check_payment_dates()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.clients%rowtype; day_text text; day_key text; money_text text; pay_text text; days_late integer;
  reminded integer := 0; marked_late integer := 0; owner_told integer := 0;
begin
  for c in
    select * from public.clients
     where not qa_only and cancelled_at is null and paused_at is null and pipeline_stopped_at is null and status::text in ('approved', 'active')
       and coalesce(billing_provider, '') <> 'complimentary' and coalesce(monthly_price, 0) > 0
       and ((billing_status = 'active' and billing_due_at < now() + interval '3 days') or billing_status in ('past_due', 'freeze_review'))
     order by id for update skip locked
  loop
    day_key := coalesce(to_char(c.billing_due_at, 'YYYY-MM-DD'), 'no-date');
    day_text := to_char(c.billing_due_at at time zone 'America/Los_Angeles', 'FMMonth FMDD');
    days_late := floor(extract(epoch from now() - c.billing_due_at) / 86400);
    money_text := public.nxq_money_text(c.monthly_price, 'USD') || ' plus sales tax where it applies';
    pay_text := ' How to pay is on the Billing page of your portal.';

    if public.nxq_client_pays_by_itself(c.id) then
      -- Never remind someone whose card is charged by itself. If nothing was seen five days after the date, only the owner looks.
      if c.billing_status = 'active' and days_late >= 5 and public.nxq_payment_date_notice(c.id, 'owner', 'account_owner_payment_missing', 'No card payment seen',
           c.business_name || ' pays through Stripe, but no payment for ' || day_text || ' was seen. Look it up in Stripe. If it is there, check that their Stripe customer is linked on your Billing page.', day_key) then
        owner_told := owner_told + 1;
      end if;
      continue;
    end if;

    if c.billing_status = 'active' then
      if days_late >= 5 then
        update public.clients set billing_status = 'past_due', billing_overdue_since = now(), billing_updated_at = now(), updated_at = now() where id = c.id;
        insert into public.activity_logs(client_id, actor_type, action, details) values (c.id, 'system', 'billing_past_due', jsonb_build_object('payment_was_due_at', c.billing_due_at, 'source', 'nxq_check_payment_dates', 'auto_freeze', false));
        perform public.nxq_payment_date_notice(c.id, 'client', 'billing_past_due_reminder', 'Your payment is late',
          'Your payment of ' || money_text || ' was due on ' || day_text || '. Your website stays on for now. Please pay soon so it can stay on.' || pay_text, day_key || ':late:0');
        perform public.nxq_payment_date_notice(c.id, 'owner', 'account_owner_payment_late', 'A client is late with a payment', c.business_name || ' has not paid for ' || day_text || '. They were reminded. If the money did arrive, record it on your Billing page.', day_key);
        marked_late := marked_late + 1;
      elsif days_late >= 0 then
        if public.nxq_payment_date_notice(c.id, 'client', 'billing_payment_due', 'Your payment is due', 'Your payment of ' || money_text || ' is due on ' || day_text || '.' || pay_text || ' If you have just paid, you can ignore this.', day_key) then reminded := reminded + 1; end if;
      else
        if public.nxq_payment_date_notice(c.id, 'client', 'billing_payment_due_soon', 'Your next payment is coming up', 'Your next payment of ' || money_text || ' is due on ' || day_text || '.' || pay_text, day_key) then reminded := reminded + 1; end if;
      end if;
    elsif c.billing_status = 'past_due' and c.billing_overdue_since < now() - interval '5 days' then
      -- Every fifth day of the fourteen days they still have.
      if public.nxq_payment_date_notice(c.id, 'client', 'billing_past_due_reminder', 'Your payment is still late', 'We have not received your payment of ' || money_text || ' yet. Your website stays on for now. Please pay soon so it can stay on.' || pay_text,
           day_key || ':late:' || floor(extract(epoch from now() - c.billing_overdue_since) / 432000)::text) then reminded := reminded + 1; end if;
    elsif c.billing_status = 'freeze_review' then
      perform public.record_billing_notification(c.id, 'freeze_review_owner_attention', 'by-hand:' || c.id || ':freeze-review:' || coalesce(to_char(c.billing_overdue_since, 'YYYYMMDD'), day_key), jsonb_build_object('requires_owner_decision', true, 'auto_freeze', false));
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'reminded', reminded, 'marked_late', marked_late, 'owner_told', owner_told, 'frozen', 0);
end;
$$;
revoke all on function public.nxq_check_payment_dates() from public, anon, authenticated;
grant execute on function public.nxq_check_payment_dates() to service_role;

do $$ begin if exists (select 1 from cron.job where jobname = 'nxq-payment-dates-daily') then perform cron.unschedule('nxq-payment-dates-daily'); end if; end $$;
select cron.schedule('nxq-payment-dates-daily', '35 20 * * *', $cron$select public.nxq_check_payment_dates();$cron$);

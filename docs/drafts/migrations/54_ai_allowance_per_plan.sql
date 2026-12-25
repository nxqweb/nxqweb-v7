-- DRAFT 54 (not applied). An allowance in dollars per plan, with its own amount for a client's first paid month.
--
-- Why: today the outside cost a client may use is a fixed share of their price. The owner decided on 2026-12-25 to set an amount per plan instead, with more in the first month
-- (that is when the website is made), a hard stop at the end of it, and extra use only when the client bought it first.
--
-- NO AMOUNT IS WRITTEN HERE. The amounts are business settings: the owner types them on /owner/billing (owner_save_ai_allowances) and can change them any day without a migration.
-- Until a plan has its amounts, that plan works exactly as before.
--
-- What changes
--   nxq_tier_economic_policies   two new empty columns: first_month_allowance_cents and monthly_allowance_cents (both or none)
--   topup_usable_cents           may now be any part of the pack price (was one fixed number), also set by the owner; the pack price itself stays
--   nxq_reserve_economic_usage   with amounts set: counts from the client's own payment day, uses the first-month amount in the first month, and past it only bought credit counts
--   nxq_record_usage_credit_purchase   credits what the owner set instead of the fixed number
-- What is new
--   nxq_client_allowance_window(client)   server only: this client's current month, from their first payment
--   nxq_ai_hold(client, feature, max_micros, key, feature_share), nxq_ai_settle(client, key, actual_micros)   server only: hold and settle AI in millionths of a dollar
--   get_my_ai_allowance()                 the signed-in client: how much is used, as a percentage (never amounts), and the day it starts again
--   owner_get_ai_allowances(), owner_save_ai_allowances(plans, usable)   the owner's settings
-- Safety kept: billing must be on, the client must be active, a use counts at its highest possible cost before it runs, two uses at once cannot both take the last cent (row lock),
-- and no plan can ever use more than 30 percent of what the client really pays, whatever is typed.
-- The table itself is already readable by the owner only (migration 296).
-- Undo: set both columns to null (the old rule is back at once).

alter table public.nxq_tier_economic_policies
  add column if not exists first_month_allowance_cents integer,
  add column if not exists monthly_allowance_cents integer;
alter table public.nxq_tier_economic_policies
  add constraint nxq_tier_allowance_both_or_none check (
    (first_month_allowance_cents is null and monthly_allowance_cents is null)
    or (first_month_allowance_cents is not null and monthly_allowance_cents is not null
        and monthly_allowance_cents between 0 and 100000 and first_month_allowance_cents between monthly_allowance_cents and 100000));
alter table public.nxq_tier_economic_policies drop constraint if exists nxq_tier_economic_policies_topup_usable_cents_check;
alter table public.nxq_tier_economic_policies
  add constraint nxq_tier_economic_policies_topup_usable_cents_check check (topup_usable_cents between 1 and topup_purchase_cents);
alter table public.nxq_usage_credit_purchases drop constraint if exists nxq_usage_credit_purchases_usable_credit_cents_check;
alter table public.nxq_usage_credit_purchases
  add constraint nxq_usage_credit_purchases_usable_credit_cents_check check (usable_credit_cents between 1 and amount_paid_cents);

-- The client's own month: it starts on the day of their first payment and moves on month by month. Without a payment on record it is the calendar month, and never a "first" one.
create or replace function public.nxq_client_allowance_window(target_client_id uuid)
returns table (starts_at timestamptz, ends_at timestamptz, is_first boolean)
language plpgsql stable security definer set search_path = public as $$
declare anchor timestamptz; n integer;
begin
  select min(created_at) into anchor from public.payment_records where client_id = target_client_id and status::text = 'active' and amount > 0;
  if anchor is null or anchor > now() then
    return query select date_trunc('month', now()), date_trunc('month', now()) + interval '1 month', false;
    return;
  end if;
  n := (extract(year from age(now(), anchor)) * 12 + extract(month from age(now(), anchor)))::integer;
  while anchor + make_interval(months => n) > now() loop n := n - 1; end loop;
  while anchor + make_interval(months => n + 1) <= now() loop n := n + 1; end loop;
  return query select anchor + make_interval(months => n), anchor + make_interval(months => n + 1), n = 0;
end;
$$;

-- One place that says how much of a client's price may go to outside costs this month (used by every function below).
create or replace function public.nxq_client_allowance(target_client_id uuid)
returns table (starts_at timestamptz, ends_at timestamptz, is_first boolean, by_amount boolean, included_cents integer, ceiling_cents integer)
language plpgsql stable security definer set search_path = public as $$
declare c record; policy public.nxq_tier_economic_policies%rowtype; period record;
begin
  select cl.monthly_price, pf.slug family_slug, pft.tier_key into c from public.clients cl
  join public.product_families pf on pf.id = cl.product_family_id
  join public.product_family_tiers pft on pft.id = cl.product_tier_id and pft.product_family_id = pf.id
  where cl.id = target_client_id;
  select * into policy from public.nxq_tier_economic_policies where product_family_slug = c.family_slug and tier_key = c.tier_key;
  if policy.tier_key is null or coalesce(c.monthly_price, 0) <= 0 then return; end if;
  if policy.monthly_allowance_cents is null then
    return query select date_trunc('month', now()), date_trunc('month', now()) + interval '1 month', false, false,
      floor(c.monthly_price * 100 * ((100 - policy.target_margin_percent) / 100))::integer, floor(c.monthly_price * 100 * ((100 - policy.minimum_margin_percent) / 100))::integer;
    return;
  end if;
  select * into period from public.nxq_client_allowance_window(target_client_id);
  included_cents := least(case when period.is_first then policy.first_month_allowance_cents else policy.monthly_allowance_cents end, floor(c.monthly_price * 30)::integer);
  -- nothing past the allowance comes out of the monthly price, only credit the client bought: so the ceiling is the allowance itself
  return query select period.starts_at, period.ends_at, period.is_first, true, included_cents, included_cents;
end;
$$;

create or replace function public.nxq_reserve_economic_usage(
  target_client_id uuid, target_estimated_provider_cost_cents integer, target_idempotency_key text,
  target_resource_key text default 'provider_cost_cents', target_metadata jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; policy public.nxq_tier_economic_policies%rowtype;
  spent_this_month integer; projected integer; included_budget integer; hard_ceiling integer;
  paid_balance integer; prior_overage integer; new_overage integer; paid_needed integer; prior_status text;
  period record;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if target_estimated_provider_cost_cents < 0 or length(coalesce(target_idempotency_key, '')) < 8 then raise exception 'Invalid economic reservation.'; end if;
  select cl.id, cl.monthly_price, cl.status::text client_status, cl.billing_status::text billing_status,
    cl.pipeline_stopped_at, coalesce(cl.qa_only, false) qa_only, pf.slug family_slug, pft.tier_key
  into c from public.clients cl
  join public.product_families pf on pf.id = cl.product_family_id
  join public.product_family_tiers pft on pft.id = cl.product_tier_id and pft.product_family_id = pf.id
  where cl.id = target_client_id for update of cl;
  if c.id is null then raise exception 'Client, product family, or tier is missing.'; end if;
  if c.qa_only then raise exception 'QA-only cost must use the protected platform budget.'; end if;
  if c.pipeline_stopped_at is not null or c.client_status not in ('approved', 'active', 'overdue') then raise exception 'Client lifecycle does not permit paid usage.'; end if;
  if c.billing_status not in ('active', 'past_due') then raise exception 'Client billing state does not permit paid usage.'; end if;
  select status into prior_status from public.nxq_economic_usage_reservations
  where client_id = target_client_id and idempotency_key = target_idempotency_key;
  if prior_status is not null then
    return jsonb_build_object('ok', true, 'allowed', prior_status <> 'released', 'idempotent', true, 'status', prior_status);
  end if;
  select * into policy from public.nxq_tier_economic_policies where product_family_slug = c.family_slug and tier_key = c.tier_key;
  if policy.tier_key is null then raise exception 'Economic policy missing; deny by default.'; end if;
  if c.monthly_price is null or c.monthly_price <= 0 then raise exception 'Approved monthly price required for economic reservation.'; end if;

  select * into period from public.nxq_client_allowance(target_client_id);
  included_budget := period.included_cents; hard_ceiling := period.ceiling_cents;
  select coalesce(sum(coalesce(actual_provider_cost_cents, estimated_provider_cost_cents)), 0)::integer into spent_this_month
  from public.nxq_economic_usage_reservations where client_id = target_client_id and status <> 'released'
    and occurred_at >= period.starts_at and occurred_at < period.ends_at;
  projected := spent_this_month + target_estimated_provider_cost_cents;
  prior_overage := greatest(spent_this_month - included_budget, 0);
  new_overage := greatest(projected - included_budget, 0);
  paid_needed := greatest(new_overage - prior_overage, 0);
  if not period.by_amount and projected > hard_ceiling then
    return jsonb_build_object('ok', false, 'allowed', false, 'reason', 'minimum_margin_ceiling_exceeded', 'included_budget_cents', included_budget,
      'hard_subscription_cost_ceiling_cents', hard_ceiling, 'projected_provider_cost_cents', projected);
  end if;
  select greatest(coalesce(sum(amount_cents), 0), 0)::integer into paid_balance from public.nxq_usage_credit_ledger where client_id = target_client_id;
  if paid_needed > paid_balance then
    return jsonb_build_object('ok', false, 'allowed', false, 'reason', 'usage_credit_required', 'included_budget_cents', included_budget,
      'hard_subscription_cost_ceiling_cents', hard_ceiling, 'paid_credit_balance_cents', paid_balance, 'paid_credit_needed_cents', paid_needed);
  end if;
  if paid_needed > 0 then
    insert into public.nxq_usage_credit_ledger(client_id, entry_type, amount_cents, idempotency_key, resource_key, metadata)
    values (target_client_id, 'usage_spend', -paid_needed, 'usage-spend:' || target_idempotency_key, target_resource_key, coalesce(target_metadata, '{}'::jsonb));
  end if;
  insert into public.nxq_economic_usage_reservations(client_id, idempotency_key, estimated_provider_cost_cents, included_budget_cents, hard_subscription_cost_ceiling_cents,
    paid_credit_spent_cents, target_margin_percent, minimum_margin_percent, metadata)
  values (target_client_id, target_idempotency_key, target_estimated_provider_cost_cents, included_budget, hard_ceiling,
    paid_needed, policy.target_margin_percent, policy.minimum_margin_percent, coalesce(target_metadata, '{}'::jsonb));
  return jsonb_build_object('ok', true, 'allowed', true, 'idempotent', false, 'included_budget_cents', included_budget,
    'hard_subscription_cost_ceiling_cents', hard_ceiling, 'projected_provider_cost_cents', projected,
    'paid_credit_spent_cents', paid_needed, 'paid_credit_balance_after_cents', greatest(paid_balance - paid_needed, 0));
end;
$$;

create or replace function public.nxq_record_usage_credit_purchase(
  target_client_id uuid, target_provider_key text, target_provider_payment_event_id text, target_amount_paid_cents integer, target_metadata jsonb default '{}'::jsonb
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare purchase_row public.nxq_usage_credit_purchases%rowtype; pack integer; usable integer;
begin
  select p.topup_purchase_cents, p.topup_usable_cents into pack, usable
  from public.clients c
  join public.product_families pf on pf.id = c.product_family_id
  join public.product_family_tiers pft on pft.id = c.product_tier_id
  join public.nxq_tier_economic_policies p on p.product_family_slug = pf.slug and p.tier_key = pft.tier_key
  where c.id = target_client_id;
  if pack is null then raise exception 'Client, product family, or tier is missing.'; end if;
  if target_amount_paid_cents is distinct from pack then raise exception 'NXQ usage top-up must be exactly % cents.', pack; end if;
  if nullif(btrim(target_provider_key), '') is null or nullif(btrim(target_provider_payment_event_id), '') is null then raise exception 'Verified provider payment identity is required.'; end if;
  insert into public.nxq_usage_credit_purchases(client_id, provider_key, provider_payment_event_id, amount_paid_cents, usable_credit_cents, recurring, auto_refill, metadata)
  values (target_client_id, btrim(target_provider_key), btrim(target_provider_payment_event_id), pack, usable, false, false, target_metadata)
  on conflict (provider_key, provider_payment_event_id) do nothing returning * into purchase_row;
  if purchase_row.id is null then
    select * into purchase_row from public.nxq_usage_credit_purchases where provider_key = btrim(target_provider_key) and provider_payment_event_id = btrim(target_provider_payment_event_id);
    return jsonb_build_object('ok', true, 'idempotent', true, 'purchase_id', purchase_row.id, 'usable_credit_cents', purchase_row.usable_credit_cents, 'recurring', false, 'auto_refill', false);
  end if;
  insert into public.nxq_usage_credit_ledger(client_id, purchase_id, entry_type, amount_cents, idempotency_key, metadata)
  values (target_client_id, purchase_row.id, 'purchase_credit', usable, 'usage-purchase:' || purchase_row.id::text, target_metadata);
  return jsonb_build_object('ok', true, 'idempotent', false, 'purchase_id', purchase_row.id, 'amount_paid_cents', pack, 'usable_credit_cents', usable,
    'nxq_retained_cents', pack - usable, 'recurring', false, 'auto_refill', false, 'carries_forward', true);
end;
$$;

-- ---- AI by the millionth of a dollar ----
-- One AI answer can cost a twentieth of a cent, and the counter above counts whole cents. These two functions add small amounts up per feature and take a cent from the allowance only when the sum needs it,
-- so rounding costs a client less than one cent per feature a month. Hold the MOST a call can cost before it runs, settle with what it did cost after.
create table if not exists public.nxq_ai_meter (
  client_id uuid not null references public.clients(id) on delete cascade,
  feature text not null check (feature ~ '^[a-z][a-z0-9_]{1,39}$'),
  period_start timestamptz not null,
  micros bigint not null default 0 check (micros >= 0),
  cents_taken integer not null default 0 check (cents_taken >= 0),
  primary key (client_id, feature, period_start)
);
create table if not exists public.nxq_ai_holds (
  client_id uuid not null references public.clients(id) on delete cascade,
  hold_key text not null check (length(hold_key) between 8 and 120),
  feature text not null,
  period_start timestamptz not null,
  max_micros bigint not null check (max_micros >= 0),
  actual_micros bigint check (actual_micros >= 0),
  cents_taken integer not null default 0,
  on_platform boolean not null default false,
  status text not null default 'held' check (status in ('held', 'settled', 'released')),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (client_id, hold_key)
);
alter table public.nxq_ai_meter enable row level security;
alter table public.nxq_ai_holds enable row level security;
revoke all on table public.nxq_ai_meter, public.nxq_ai_holds from public, anon, authenticated;

-- {"allowed": true} or {"allowed": false, "reason": "allowance_used" | "feature_share_used" | "not_paid" | "switched_off" | "no_plan"}. The same key again: the same answer, nothing counted twice
-- ("repeated": true means this call was already held before, so do not call the AI again for it).
-- feature_share: the most this feature may use of the month's allowance, in percent (1 to 100); null = no own limit. Bought credit is never spent past a feature's share.
create or replace function public.nxq_ai_hold(target_client_id uuid, target_feature text, target_max_micros bigint, target_hold_key text, target_feature_share integer default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c record; period record; earlier public.nxq_ai_holds%rowtype; meter public.nxq_ai_meter%rowtype; need integer; result jsonb; reservation text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  if target_feature is null or target_feature !~ '^[a-z][a-z0-9_]{1,39}$' or target_max_micros is null or target_max_micros not between 0 and 100000000
     or length(coalesce(target_hold_key, '')) not between 8 and 120 or target_feature_share not between 1 and 100 then raise exception 'Invalid AI hold.'; end if;
  select cl.id, coalesce(cl.qa_only, false) qa_only, cl.pipeline_stopped_at, cl.status::text client_status, cl.billing_status::text billing_status into c from public.clients cl where cl.id = target_client_id for update;
  if c.id is null then raise exception 'Client not found.'; end if;
  select * into earlier from public.nxq_ai_holds where client_id = target_client_id and hold_key = target_hold_key;
  if found then return jsonb_build_object('allowed', earlier.status <> 'released', 'repeated', true, 'status', earlier.status); end if;
  if not exists (select 1 from public.nxq_platform_cost_settings where singleton and enabled and not emergency_stop) then return jsonb_build_object('allowed', false, 'reason', 'switched_off'); end if;
  if not c.qa_only and (c.billing_status not in ('active', 'past_due') or c.pipeline_stopped_at is not null or c.client_status not in ('approved', 'active', 'overdue')) then return jsonb_build_object('allowed', false, 'reason', 'not_paid'); end if;
  if c.qa_only then
    select date_trunc('month', now()) starts_at, null::integer included_cents into period;
  else
    select * into period from public.nxq_client_allowance(target_client_id);
    if period.starts_at is null then return jsonb_build_object('allowed', false, 'reason', 'no_plan'); end if;
  end if;
  insert into public.nxq_ai_meter(client_id, feature, period_start) values (target_client_id, target_feature, period.starts_at) on conflict do nothing;
  select * into meter from public.nxq_ai_meter where client_id = target_client_id and feature = target_feature and period_start = period.starts_at for update;
  if target_feature_share is not null and period.included_cents is not null and meter.micros + target_max_micros > period.included_cents::bigint * 100 * target_feature_share then
    return jsonb_build_object('allowed', false, 'reason', 'feature_share_used');
  end if;
  need := greatest(ceil((meter.micros + target_max_micros) / 10000.0)::integer - meter.cents_taken, 0);
  reservation := 'ai:' || target_feature || ':' || target_client_id::text || ':' || target_hold_key;
  if need > 0 then
    if c.qa_only then result := public.nxq_reserve_platform_usage('ai:' || target_feature, need, reservation, jsonb_build_object('qa_only', true));
    else result := public.nxq_reserve_economic_usage(target_client_id, need, reservation, 'provider_cost_cents', jsonb_build_object('feature', target_feature)); end if;
    if not coalesce((result->>'allowed')::boolean, false) then return jsonb_build_object('allowed', false, 'reason', case when c.qa_only then 'switched_off' else 'allowance_used' end); end if;
  end if;
  insert into public.nxq_ai_holds(client_id, hold_key, feature, period_start, max_micros, cents_taken, on_platform) values (target_client_id, target_hold_key, target_feature, period.starts_at, target_max_micros, need, c.qa_only);
  update public.nxq_ai_meter set micros = micros + target_max_micros, cents_taken = cents_taken + need where client_id = target_client_id and feature = target_feature and period_start = period.starts_at;
  return jsonb_build_object('allowed', true, 'repeated', false, 'status', 'held');
end;
$$;

-- actual: what the call did cost. null = it never ran, nothing is counted. A call that failed after it started, or whose cost is unknown, is settled with the held amount. More than was held is refused.
create or replace function public.nxq_ai_settle(target_client_id uuid, target_hold_key text, target_actual_micros bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare held public.nxq_ai_holds%rowtype; meter public.nxq_ai_meter%rowtype; spare integer; keep integer; reservation text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service-role access required.'; end if;
  perform 1 from public.clients where id = target_client_id for update;
  select * into held from public.nxq_ai_holds where client_id = target_client_id and hold_key = target_hold_key for update;
  if not found then raise exception 'AI hold not found.'; end if;
  if held.status <> 'held' then return jsonb_build_object('ok', true, 'repeated', true, 'status', held.status); end if;
  if target_actual_micros < 0 or target_actual_micros > held.max_micros then raise exception 'The cost is outside what was held.'; end if;
  update public.nxq_ai_meter set micros = micros - held.max_micros + coalesce(target_actual_micros, 0)
  where client_id = target_client_id and feature = held.feature and period_start = held.period_start returning * into meter;
  -- whole cents the sum no longer needs go back, as far as this hold took them
  spare := least(held.cents_taken, greatest(meter.cents_taken - ceil(meter.micros / 10000.0)::integer, 0)); keep := held.cents_taken - spare;
  if held.cents_taken > 0 then
    reservation := 'ai:' || held.feature || ':' || target_client_id::text || ':' || target_hold_key;
    if held.on_platform then perform public.nxq_finalize_platform_usage(reservation, case when keep > 0 then keep end, keep = 0);
    else perform public.nxq_finalize_economic_usage(target_client_id, reservation, case when keep > 0 then keep end, keep = 0); end if;
    update public.nxq_ai_meter set cents_taken = cents_taken - spare where client_id = target_client_id and feature = held.feature and period_start = held.period_start;
  end if;
  update public.nxq_ai_holds set status = case when target_actual_micros is null then 'released' else 'settled' end, actual_micros = coalesce(target_actual_micros, 0), cents_taken = keep, settled_at = now()
  where client_id = target_client_id and hold_key = target_hold_key;
  return jsonb_build_object('ok', true, 'repeated', false, 'status', case when target_actual_micros is null then 'released' else 'settled' end);
end;
$$;

-- What the client sees: a share, a day, and whether bought credit is left. {"on": false} while the owner has not set amounts for their plan.
create or replace function public.get_my_ai_allowance()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c record; policy public.nxq_tier_economic_policies%rowtype; period record; included integer; spent integer; credit integer;
begin
  select cl.id, cl.monthly_price, cl.billing_status::text billing_status, coalesce(cl.qa_only, false) qa_only, pf.slug family_slug, pft.tier_key into c
  from public.clients cl
  left join public.product_families pf on pf.id = cl.product_family_id
  left join public.product_family_tiers pft on pft.id = cl.product_tier_id
  where cl.auth_user_id = auth.uid() order by cl.created_at desc limit 1;
  if c.id is null then raise exception 'Client workspace not found.'; end if;
  select * into policy from public.nxq_tier_economic_policies where product_family_slug = c.family_slug and tier_key = c.tier_key;
  if policy.monthly_allowance_cents is null or c.qa_only or coalesce(c.monthly_price, 0) <= 0 then return jsonb_build_object('on', false); end if;
  select * into period from public.nxq_client_allowance(c.id);
  included := period.included_cents;
  select coalesce(sum(coalesce(actual_provider_cost_cents, estimated_provider_cost_cents)), 0)::integer into spent
  from public.nxq_economic_usage_reservations where client_id = c.id and status <> 'released' and occurred_at >= period.starts_at and occurred_at < period.ends_at;
  select greatest(coalesce(sum(amount_cents), 0), 0)::integer into credit from public.nxq_usage_credit_ledger where client_id = c.id;
  return jsonb_build_object('on', true, 'paid', c.billing_status in ('active', 'past_due'), 'first_month', period.is_first,
    'used_percent', case when included <= 0 then 100 else least(100, floor(spent * 100.0 / included))::integer end,
    'starts_again', to_char(period.ends_at at time zone 'utc', 'YYYY-MM-DD'), 'extra_left', credit > 0, 'pack_price_cents', policy.topup_purchase_cents);
end;
$$;

create or replace function public.owner_get_ai_allowances()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  return (select jsonb_build_object(
    'pack_price_cents', max(p.topup_purchase_cents), 'pack_usable_cents', max(p.topup_usable_cents),
    'plans', jsonb_agg(jsonb_build_object('tier', p.tier_key, 'name', t.name, 'price', t.monthly_price, 'first_month_cents', p.first_month_allowance_cents, 'monthly_cents', p.monthly_allowance_cents)
      order by t.sort_order, p.tier_key))
    from public.nxq_tier_economic_policies p
    join public.product_families f on f.slug = p.product_family_slug
    join public.product_family_tiers t on t.product_family_id = f.id and t.tier_key = p.tier_key
    where p.product_family_slug = 'business');
end;
$$;

-- plans: [{"tier": "starter", "first_month_cents": 100, "monthly_cents": 50}, ...]; null for both amounts puts a plan back on the old rule.
create or replace function public.owner_save_ai_allowances(plans jsonb, pack_usable_cents integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare item jsonb; first_cents integer; month_cents integer; price numeric; pack integer;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if jsonb_typeof(plans) is distinct from 'array' or jsonb_array_length(plans) not between 1 and 4 then raise exception 'Send one line for each plan.'; end if;
  select max(topup_purchase_cents) into pack from public.nxq_tier_economic_policies where product_family_slug = 'business';
  if pack_usable_cents is null or pack_usable_cents < 1 or pack_usable_cents * 100 > pack * 30 then raise exception 'An extra pack may cost us at most 30 percent of its price.'; end if;
  for item in select value from jsonb_array_elements(plans) loop
    select t.monthly_price into price from public.product_family_tiers t join public.product_families f on f.id = t.product_family_id
    where f.slug = 'business' and t.tier_key = item->>'tier';
    if not found then raise exception 'Unknown plan.'; end if;
    if (item->>'first_month_cents') !~ '^\d{1,6}$' or (item->>'monthly_cents') !~ '^\d{1,6}$' then raise exception 'Amounts must be whole cents.'; end if;
    first_cents := (item->>'first_month_cents')::integer; month_cents := (item->>'monthly_cents')::integer;
    if (first_cents is null) <> (month_cents is null) then raise exception 'Fill in both amounts for a plan, or none.'; end if;
    if first_cents < month_cents then raise exception 'The first month cannot be lower than the other months.'; end if;
    if price is not null and first_cents > price * 30 then raise exception 'That would leave less than 70 percent of the plan price.'; end if;
    update public.nxq_tier_economic_policies set first_month_allowance_cents = first_cents, monthly_allowance_cents = month_cents, updated_at = now()
    where product_family_slug = 'business' and tier_key = item->>'tier';
  end loop;
  update public.nxq_tier_economic_policies p set topup_usable_cents = owner_save_ai_allowances.pack_usable_cents, updated_at = now() where p.product_family_slug = 'business';
  return public.owner_get_ai_allowances();
end;
$$;

revoke all on function public.nxq_client_allowance_window(uuid) from public, anon, authenticated;
revoke all on function public.nxq_client_allowance(uuid) from public, anon, authenticated;
revoke all on function public.nxq_ai_hold(uuid, text, bigint, text, integer) from public, anon, authenticated;
revoke all on function public.nxq_ai_settle(uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.nxq_reserve_economic_usage(uuid, integer, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.nxq_record_usage_credit_purchase(uuid, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.get_my_ai_allowance() from public, anon;
revoke all on function public.owner_get_ai_allowances() from public, anon;
revoke all on function public.owner_save_ai_allowances(jsonb, integer) from public, anon;
grant execute on function public.nxq_client_allowance_window(uuid) to service_role;
grant execute on function public.nxq_client_allowance(uuid) to service_role;
grant execute on function public.nxq_ai_hold(uuid, text, bigint, text, integer) to service_role;
grant execute on function public.nxq_ai_settle(uuid, text, bigint) to service_role;
grant execute on function public.nxq_reserve_economic_usage(uuid, integer, text, text, jsonb) to service_role;
grant execute on function public.nxq_record_usage_credit_purchase(uuid, text, text, integer, jsonb) to service_role;
grant execute on function public.get_my_ai_allowance() to authenticated;
grant execute on function public.owner_get_ai_allowances() to authenticated;
grant execute on function public.owner_save_ai_allowances(jsonb, integer) to authenticated;

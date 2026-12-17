-- 314: promoted from draft 27 on 2026-12-16 (owner approved in chat); NOT applied until the guarded staging run. Membership becomes its own product,
-- per client (decision G2, same pattern as Booking in migration 312). Depends on 312 (applied on staging). Applying it is a gated step (read-only
-- validation, the confirmation phrase, the owner's Approve click). Test: scripts/sql/local-full-schema/regression/314_members_product_gate.test.sql;
-- planted-bug control: scripts/control-members-gate.mjs.
--
-- What it changes (two functions of migration 284, everything else in them is the 284 text, verified by diff):
--  * nxq_member_owner_store(): the one helper every owner membership function goes through (list, save tier, save member, remove member,
--    members-only flag). A client without the Membership product is refused with a plain sentence. Pausing or cancelling the product closes it at once.
--  * get_my_membership_status(): a shopper asking "am I a member here?" of a store whose owner does not have Membership is simply "not a member".
-- Existing clients keep what they have: every client that already has a member tier or a member gets an owner-added Membership row (like Booking in 312).
-- No table, policy, grant or signature change; rollback is re-creating the two functions from 284 (the Membership rows may stay).

create or replace function public.nxq_member_owner_store()
returns table (owner_client uuid, owner_storefront uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  store_uuid uuid;
begin
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  if not public.client_has_product(client_uuid, 'membership') then raise exception 'Membership is not available for your account right now. Please contact us.'; end if;
  select s.id into store_uuid from public.commerce_storefronts s where s.client_id = client_uuid order by s.created_at limit 1;
  if store_uuid is null then raise exception 'Create your storefront first.'; end if;
  return query select client_uuid, store_uuid;
end;
$$;

create or replace function public.get_my_membership_status(store_slug_value text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  ctx record;
  m record;
begin
  select * into ctx from public.nxq_shopper_context(store_slug_value);
  -- A store whose owner does not have the Membership product has no members to find (the shopper is simply not a member).
  if not exists (
    select 1 from public.commerce_storefronts s
    where s.id = ctx.shopper_storefront and public.client_has_product(s.client_id, 'membership')
  ) then
    return jsonb_build_object('is_member', false);
  end if;
  select mem.status, mem.renews_on, t.name as tier_name, t.perks as tier_perks, t.active as tier_active
  into m
  from public.commerce_members mem
  join public.commerce_member_tiers t on t.id = mem.tier_id
  where mem.storefront_id = ctx.shopper_storefront and mem.email = ctx.shopper_email;

  if m.status is null then
    return jsonb_build_object('is_member', false);
  end if;
  return jsonb_build_object(
    'is_member', m.status = 'active' and m.tier_active,
    'status', m.status,
    'tier', m.tier_name,
    'perks', m.tier_perks,
    'renews_on', m.renews_on
  );
end;
$$;

-- Backfill: clients that already use Membership keep it (they would otherwise lose a page they set up).
insert into public.client_products (client_id, product_family_slug, tier_key, status, source, note)
select distinct x.client_id, 'membership', 'starter', 'active', 'owner', 'Kept on when the Membership gate arrived: this client already had member tiers or members.'
from (
  select client_id from public.commerce_member_tiers
  union
  select client_id from public.commerce_members
) x
on conflict (client_id, product_family_slug) do nothing;

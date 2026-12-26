-- Regression test for migration 313 (promoted from draft 26). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
do $$
declare breaks text;
begin
  -- The ladder: every feature a lower tier of a product has is on every higher tier of that product.
  select string_agg(format('%s/%s missing on %s', lo.product_family_slug, lo.feature_key, hi_tier), ', ' order by lo.product_family_slug, lo.feature_key, hi_tier)
  into breaks
  from public.nxq_tier_entitlements lo
  cross join lateral unnest(array['starter', 'growth', 'intelligence', 'enterprise']) with ordinality as t(hi_tier, hi_pos)
  where lo.enabled
    and lo.tier_key in ('starter', 'growth', 'intelligence', 'enterprise')
    and t.hi_pos > array_position(array['starter', 'growth', 'intelligence', 'enterprise'], lo.tier_key)
    and not exists (select 1 from public.nxq_tier_entitlements hi where hi.product_family_slug = lo.product_family_slug and hi.tier_key = t.hi_tier and hi.feature_key = lo.feature_key and hi.enabled);
  if breaks is not null then raise exception 'the tier ladder is still broken: %', breaks; end if;
  -- Nothing was turned off and Starter did not gain anything.
  if exists (select 1 from public.nxq_tier_entitlements where tier_key = 'starter' and feature_key in ('lead_scoring_basic', 'competitor_opportunities') and enabled) then raise exception 'Starter gained a Growth feature'; end if;
  if (select count(*) from public.nxq_tier_entitlements where feature_key in ('lead_scoring_basic', 'competitor_opportunities') and enabled) <> 6 then raise exception 'expected exactly Growth, Intelligence and Enterprise to have both features'; end if;
end $$;
select 'DRAFT_TEST_OK';
rollback;

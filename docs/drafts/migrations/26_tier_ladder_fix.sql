-- DRAFT 26 (NOT a migration, NOT applied): "Everything in Growth" must be true in the database too.
-- Found 2026-12-15 by the tier matrix (docs/TIER_MATRIX.md, scripts/test-tier-matrix.mjs): migration 243 gave Growth two features that it did not
-- give Intelligence or Enterprise (basic lead scoring, competitor opportunities). Nothing checks either feature yet, so no client is affected today;
-- the day one is built with the usual deny-by-default check, the higher plans would be refused. This adds the four missing rows. Additive only:
-- no row is removed or turned off, and nothing else changes. Applying it is a gated step (dry run, owner phrase, Approve).
insert into public.nxq_tier_entitlements (product_family_slug, tier_key, feature_key, enabled, limits)
values
  ('business', 'intelligence', 'lead_scoring_basic', true, '{}'::jsonb),
  ('business', 'intelligence', 'competitor_opportunities', true, '{}'::jsonb),
  ('business', 'enterprise', 'lead_scoring_basic', true, '{}'::jsonb),
  ('business', 'enterprise', 'competitor_opportunities', true, '{}'::jsonb)
on conflict (product_family_slug, tier_key, feature_key) do update
  set enabled = true, updated_at = now()
  where public.nxq_tier_entitlements.enabled is distinct from true;

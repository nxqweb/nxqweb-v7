# Parked function and workflow patches (NOT applied)

A patch here is a finished, tested change to an Edge function or a workflow file that needs NO database change. It is parked, not applied, because changing a function means a guarded deploy
(deploy ships ALL functions) and a QA run, and a workflow file is a gated file type. Each one is checked by its own test to still apply to today's file, so it is ready on the day it is needed.
(Patches that wait for a database change live in `docs/drafts/patches/`, guarded by `scripts/test-parked-patches.mjs`.)

| Patch | Fixes | What it does | Test |
|---|---|---|---|
| `prepare-build-plan.multi-page.patch` | Multi-page template (planner side) | Cuts the page list on the owner approval card to the tier set (Starter 3) and marks NEW plans `business-v2` (applying it is the switch; saved plans stay v1). Apply WITH the builder patch, never alone. No new secret. | `npm run test:multi-page-planner` (+ `-control`) |
| `build-business-website.multi-page.patch` | Multi-page template (builder side) | Copies only the pages that are on from `templates/business-v2`, one title and description per page, removes menu links to pages that are off; v1 stays the default and only a plan saying exactly `business-v2` uses v2. Uses `_shared/multi-page.mjs`. Needs no new secret. | `npm run test:multi-page-builder` (+ `-control`) |

## Adopting (each step needs the owner's explicit go in chat)
1. `git apply docs/drafts/function-patches/<patch>`. For the two function patches, then flip the "not patched yet" checks in their test files (they already accept an adopted state) and run `npm run test:ci-parity`.
2. A guarded function deploy (ships all functions) and one QA run. For `static-seo` check the step output of a real build: `static_seo.applied` should list 9 parts and `skipped` should be empty.
3. The dispatcher patch is a workflow change: approve it, apply it, then read the next scheduled run's log.

## Stacking
`build-business-website.static-seo.patch` and `docs/drafts/patches/15_builder_brand.patch` both edit the same builder. They are written not to touch each other's lines and the test `test:static-seo` proves they apply together in EITHER order.

**Adopted 2026-12-02:** the page-order (F2) and static-SEO (F3) patches were applied to the builder and planner source and their files removed. NOT live until the guarded function deploy. `dispatcher-add-missing-lanes.patch` stays parked until Phase 4.

**Adopted 2026-12-02 (owner approval, D3 = A):** `dispatcher-add-missing-lanes.patch` was applied to the staging dispatcher workflow and its file removed.

**Adopted 2026-12-04 (owner approved deploy day 3):** the reviews patches (planner, builder, client form, template) were applied to the source and their files removed; the multi-page builder and planner patches were applied too, and their two files stay only because their offline tests and controls still read them. NOT live until the guarded function deploy and the site deploy.

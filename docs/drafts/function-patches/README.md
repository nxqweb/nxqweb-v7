# Parked function and workflow patches (NOT applied)

A patch here is a finished, tested change to an Edge function or a workflow file that needs NO database change. It is parked, not applied, because changing a function means a guarded deploy
(deploy ships ALL functions) and a QA run, and a workflow file is a gated file type. Each one is checked by its own test to still apply to today's file, so it is ready on the day it is needed.
(Patches that wait for a database change live in `docs/drafts/patches/`, guarded by `scripts/test-parked-patches.mjs`.)

| Patch | Fixes | What it does | Test |
|---|---|---|---|
| `prepare-build-plan.page-order.patch` | Audit F2 | The planner no longer cuts its page list from the END, which dropped "Contact" for a trade business with 5 or more services on Starter. Uses `supabase/functions/_shared/page-plan.mjs` (already in the repo) | `npm run test:page-plan` and its control run |
| `build-business-website.static-seo.patch` | Audit F3 | The builder writes the real title, description, share tags, structured data, headline and the two hero cards into the SAVED page, so link previews and visitors without scripts see them. Uses `supabase/functions/_shared/static-seo.mjs` (already in the repo). The template's own script (`app.js`, already changed) adds no second copy | `npm run test:static-seo`, its control run, and `scripts/manual/static-seo-e2e.mjs` (real browser) |
| `dispatcher-add-missing-lanes.patch` | Audit F9 | Adds the two workers nothing ever wakes (`apply-business-change-request`, `build-business-location-pages`) to the STAGING dispatcher. Two lines in a workflow file (gated: needs the owner's approval) | `npm run test:dispatch-lanes` and its control run |

## Adopting (each step needs the owner's explicit go in chat)
1. `git apply docs/drafts/function-patches/<patch>`. For the two function patches, then flip the "not patched yet" checks in their test files (they already accept an adopted state) and run `npm run test:ci-parity`.
2. A guarded function deploy (ships all functions) and one QA run. For `static-seo` check the step output of a real build: `static_seo.applied` should list 9 parts and `skipped` should be empty.
3. The dispatcher patch is a workflow change: approve it, apply it, then read the next scheduled run's log.

## Stacking
`build-business-website.static-seo.patch` and `docs/drafts/patches/15_builder_brand.patch` both edit the same builder. They are written not to touch each other's lines and the test `test:static-seo` proves they apply together in EITHER order.

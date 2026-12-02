# Parked front-end patches (NOT applied)

A patch here is finished, tested screen work that calls database functions which only exist in a draft migration.
The CI rule "every source RPC call has a captured migration definition" (correctly) refuses such calls in `src/`,
so the screens wait here until the owner approves promoting the draft.

| Patch | Needs draft | What it adds |
|---|---|---|
| `15_builder_brand.patch` | 15 | The website builder publishes the client's logo and background (`brand/logo.ext`, `brand/background.ext`) and writes the two config fields; imports `supabase/functions/_shared/site-brand.mjs` (already in the repo). Function change: needs a guarded deploy |
| `15_portal_brand.patch` | 15 | The "Your logo and background" card for the client portal (`ClientSiteBrand`), its database connection and switch, wiring into the setup form and the Business changes page, the setup brief's photo-background hint, and a browser harness plus `scripts/manual/site-brand-e2e.mjs`. Uses `src/lib/siteBrand.ts` (already in the repo) |

To apply after the draft is promoted to a real migration: `git apply docs/drafts/patches/<name>.patch`, then `npm run test:ci-parity`.
If the patch no longer applies because the files changed, re-make the same edits by hand; the patch is the reference.

A patch goes stale whenever the pages it touches change. `scripts/test-parked-patches.mjs` fails as soon as that happens (and every patch must be listed in it). To refresh: commit your work, run `git apply --3way docs/drafts/patches/<name>.patch`, fix any conflict, run the store tests (two shipping checks fail on purpose while the screens are wired), write the new diff of the parked files over the patch, then take the screens out again with `git apply -R`.

Patch 09 (late payment button) was applied on 2026-11-18 when draft 09 became migration 295, and deleted.

Patch 10 note: after applying it, three older tests that say "nothing in the app uses these rules yet" become false on purpose and must be flipped to "the card uses them": `scripts/test-logo-rules.mjs` (last-but-one check), `scripts/test-background-upload-and-generator.mjs` and `scripts/test-background-generation.mjs` (the "nothing in the app uses these" checks, for `backgroundRules`). Patches 08 and 10 both edit `src/pages/ClientCommerceLiveStore.tsx` in different places; they were checked to apply together (08 first, then 10).

Patch 11 note: patches 08, 10 and 11 were checked to apply together and to compile and lint together (2026-11-24). Patch 11 edits `src/App.tsx` and `src/pages/OwnerPortal.tsx` (two one-line additions each) and adds `src/pages/OwnerBackgrounds.tsx`.

Patch 12 note: its import line sits at the END of `src/pages/ClientCommerceLiveStore.tsx` on purpose, so it never shares lines with patches 08 and 10, which edit the same page. Patches 08, 10, 11 and 12 were checked to apply together in three different orders and to compile and lint together (2026-11-24).

Patches 08, 10, 11 and 12 were APPLIED on 2026-11-24 (drafts 06, 08, 10 and 11 became migrations 296 to 299 on the owner's go) and deleted. Nothing is parked right now; the folder is kept for the next one.

Patches 15_builder_brand and 15_portal_brand (2026-12-02): both wait for draft 15. Each was applied to a clean tree and re-checked (lint, type-check, production build, and for the portal patch the real-browser test) and then reversed. The portal patch needs no edits to older tests: the logo and background rules are imported only by `src/lib/siteBrand.ts` (named in `scripts/test-logo-rules.mjs` and `scripts/test-background-upload-and-generator.mjs`). After applying them, flip the `scripts/test-site-brand*.mjs` "still a draft" checks and delete the two entries in `scripts/test-parked-patches.mjs`.

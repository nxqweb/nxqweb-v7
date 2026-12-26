# Client logo and background on the Business website (plan and status, 2026-12-02)

Owner ask: a client uploads their logo into a specific spot on their site, and their background is either made for them or uploaded by them, so the one-page site looks like THEIR brand.
This follows `docs/TIER_PROMISE_AUDIT_2026-12.md` (findings F1 and F5). Page promise: Option A was chosen and applied (see "Public wording" below); this is the first step of "make the single page excellent".

## What is built now (template source only, tested, NOT live)
The Business template (`templates/business-v1`: `index.html`, `styles.css`, `app.js` only, so the build's file list does not change) now understands two optional fields in `site.config.js`:
```
brand:  { logo: { src: "./brand/logo.png" | .webp | .jpg | .jpeg, showName: true|false } }
design: { background: { type: "image", src: "./brand/background.(png|webp|jpg|jpeg)", dim: 0..0.85 }
                    | { type: "style", style: "aurora" | "grid" | "spotlight" | "ambient" } }
```
- **Logo spot:** the header (replacing the letter mark) and a large plate in the hero (replacing the filler cards). The plate colour is chosen automatically so the logo stays readable: a dark logo gets a light plate, a white logo a dark plate, a logo with its own solid background a light plate. `showName: false` keeps the business name for screen readers but does not draw it next to a logo that already spells it.
- **Background, uploaded:** the picture is dimmed automatically by exactly as much as the page's SOFTEST text needs (contrast 5 or more against the real theme colours, re-worked when a visitor switches light and dark); the requested `dim` is a minimum; the dim is capped at 0.85.
- **Background, "we create it":** three built-in styles drawn from the theme's own colours with plain CSS (no picture file, no provider, no cost). `ambient` is today's default look.
- **Also fixed in the same pass:** the letter mark was always "N" (NXQX's letter) for every client; it is now the business's own first letter. The two hero cards no longer show the same filler words for every client (they show the business's own first two services) and they stack on tablet and phone so one can no longer cover the other (measured 67 px overlap before).
- **Safety:** file names are chosen by NXQX and checked with strict patterns (nothing else is ever loaded; no remote addresses, no SVG); a picture is only shown after it has really loaded (a missing file leaves the page as it was); nothing from the config is turned into markup; everything works under the template's own content security policy.

## Proof
- `npm run test:business-template-brand` (in CI, offline): the rules that must not be deleted.
- `scripts/manual/business-brand-e2e.mjs` (real browser, needs Playwright; run `PW_FROM=<node_modules>/ node scripts/manual/business-brand-e2e.mjs`): 44 printed checks (plus loops over hostile paths and dim values that print only if something fails) including dark, white and solid-background logos, hostile and missing paths, worst-case bright and dark pictures measured on rendered pixels, light and dark switching, three screen widths and the template's real security policy enforced.
- `scripts/control-business-brand.mjs`: breaks 15 rules one at a time and demands the browser test goes red each time.
- The pixel check caught a real bug before commit: the page body painted an opaque gradient over the new background layer, so the picture was invisible while every structural check said "visible". Fixed (`html[data-bg] body { background: transparent }`) and the test now requires the picture to be visible in real pixels.

## Built since as PARKED DRAFTS (2026-12-02, owner chose Option A: build the parked drafts) and still NOT live
Nothing below is applied, deployed or switched on. Each piece is tested and waiting for the owner's go.
1. **Database: draft migration** `docs/drafts/migrations/15_site_brand.sql` (+ sidecar test; local full-schema 71/71, eight SQL control runs each turned the harness red). Two new picture roles (`logo`, `background`) in `client_site_photos` with at most one of each per client; an owner "hide" flag; a small choices table (`client_site_brand`: show my name next to the logo; no background, one of three built-in looks, or my own picture); client functions to list, save, remove and set choices; one owner function to hide or show; and `get_site_brand_for_build` for the builder, which only returns pictures whose malware scan came back clean AND released, not hidden by the owner, for a live non-QA client. Rules: own files only, PNG / JPG / WebP only (no SVG), at most 10 MB, one file one role. `save_my_site_photo` is re-created with ONE change: the 24-photo limit no longer counts the logo and background.
2. **Builder:** `supabase/functions/_shared/site-brand.mjs` (pure helper, committed, unused until wired; fixed file names we choose, strict checks, config merge, stale cleanup) and the parked patch `docs/drafts/patches/15_builder_brand.patch` (publishes `brand/logo.ext` and `brand/background.ext` with every protection the "Our work" photos have: pause and kill-switch check before each download and delete, real type and fingerprint check, temporary problems retry and never drop a live picture). Tests: `npm run test:site-brand` (37 checks) and `npm run test:site-brand-control` (17 broken rules, each turned it red).
3. **Portal:** `src/lib/siteBrand.ts` (pure rules, committed: reuses the store's logo and background rules, refuses SVG, re-checks everything the database returns, shrinks without losing a logo's see-through areas) and the parked patch `docs/drafts/patches/15_portal_brand.patch` (the card `ClientSiteBrand`, its database connection, the on/off switch, wiring into both the setup form and the Business changes page, a small wording fix in the setup brief, and an in-memory browser harness). Tests: `npm run test:site-brand-ui` (offline), `npm run test:site-brand-ui-control` (10 broken rules), and `scripts/manual/site-brand-e2e.mjs` (real browser against the in-memory harness, 40 printed checks; run from the applied patch: lint clean, type-check clean, production build clean).
4. The portal check found and fixed a real usability bug: the store's rule judges the ORIGINAL file against 10 MB, which would have refused a normal 14 MB phone photo although it ends up about 1 MB after shrinking. Here an original may be up to 25 MB and the SHRUNK result must fit the builder's 8 MB.

## Still NOT live: what is left, all gated (each needs the owner's explicit go in chat)
1. Promote draft 15 to a real migration (number on approval; drafts 05, 13 and 14 are waiting too) and apply it through the guarded staging workflow (validate first, the owner types the phrase and clicks Approve).
2. `git apply docs/drafts/patches/15_builder_brand.patch`, flip the two "builder does not call it yet" checks in `scripts/test-site-brand.mjs`, `npm run test:ci-parity`, then the guarded function deploy.
3. `git apply docs/drafts/patches/15_portal_brand.patch`, delete both entries in `scripts/test-parked-patches.mjs`, flip the "no page uses the card yet" and "patch exists" checks in `scripts/test-site-brand-ui.mjs`, `npm run test:ci-parity`, then the 15-credit site deploy.
4. Confirm which branch or tag `build-business-website` fetches the template from, because the template reaches real builds only through it (nothing changes for an existing site until it is rebuilt).
5. One QA run with a client who uploaded a logo and a background, then (and only then) add "your logo and background" to the public promises.
6. AI-made backgrounds still need a provider, key and spending cap (the three built-in looks are the free "we create it").

## Public wording (Option A, applied in source, goes live with the next site deploy)
Starter: "Premium one-page website: services, about, photos and contact" (was "Premium 1-3 page website"). Growth: the line "Up to 5 core pages" is gone and "Service-area and local SEO structure" now reads "Service-area details and local-business search markup". Logo and background upload are deliberately NOT promised anywhere until steps 1 to 3 are live (the promise-audit rule). The page limits in the database (5 / 12 / 25) still exist and are harmless; `docs/TIER_PROMISE_AUDIT_2026-12.md` F2 (the Contact page can be dropped from the plan list) is still open.

## Suggested order
(a) Draft migration for the two roles with a sidecar test and control runs. (b) A pure `site-brand` helper plus a parked builder patch with tests. (c) The portal slots as a parked patch with a browser check. (d) Owner decisions below. Then one guarded deploy and one QA run for all of it together.

## Owner decisions
1. DECIDED (Option A, 2026-12-02): a client's uploaded logo or background goes live automatically after the malware scan and the automatic dimming; the owner can hide it with one call (`owner_set_site_brand_hidden`). Not decided: an owner screen for that button (the function exists in the draft; the screen is not built).
2. Recommended and built that way: a client who uploads nothing keeps today's look; the three built-in looks are opt-in.
3. Recommended and built that way: PNG, JPG and WebP only; no SVG logos until a safe cleaner exists.
4. Open: should the owner be told when a client uploads a background (a notification), or is the hide button enough?

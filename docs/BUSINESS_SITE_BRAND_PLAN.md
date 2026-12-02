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

## What is NOT live (each step is gated or needs the owner's go)
1. **The builder does not copy the pictures yet.** `build-business-website` must publish the client's logo and background into `./brand/` under the fixed names and write the two config fields (like the "Our work" photos already work). A function change: parked as a patch, needs a guarded deploy and a QA run.
2. **The database has no logo or background role yet.** `client_site_photos.role` accepts only `work` and `site` (migration 276). Needs a migration (parked draft): two new roles, at most one of each per client, and `get_site_photos_for_build` returning them (clean, released scans only, as today).
3. **No upload screen yet.** The portal photo page needs a "Your logo" slot (reusing the tested store helpers: size rules in `logoRules.ts`, automatic transparent cut-out in `logoCutout.ts`, rights tick) and a "Your background" slot (upload with `backgroundRules.ts`, or pick a built-in style with a live preview). Parked as a portal patch until the migration exists.
4. **AI-made backgrounds** need a provider, key and spending cap (the store version already has a parked generator and owner approval flow). The three built-in styles are the free "we create it" until then.
5. **The template reaches real builds only through the repo reference the builder reads.** Confirm which branch or tag `build-business-website` fetches templates from before promising a date; nothing changes for existing sites unless they are rebuilt.

## Public wording (Option A, applied in source, goes live with the next site deploy)
Starter: "Premium one-page website: services, about, photos and contact" (was "Premium 1-3 page website"). Growth: the line "Up to 5 core pages" is gone and "Service-area and local SEO structure" now reads "Service-area details and local-business search markup". Logo and background upload are deliberately NOT promised anywhere until steps 1 to 3 are live (the promise-audit rule). The page limits in the database (5 / 12 / 25) still exist and are harmless; `docs/TIER_PROMISE_AUDIT_2026-12.md` F2 (the Contact page can be dropped from the plan list) is still open.

## Suggested order
(a) Draft migration for the two roles with a sidecar test and control runs. (b) A pure `site-brand` helper plus a parked builder patch with tests. (c) The portal slots as a parked patch with a browser check. (d) Owner decisions below. Then one guarded deploy and one QA run for all of it together.

## Owner decisions for the next step
1. Does a client's uploaded BACKGROUND need the owner's approval before it goes live (as store backgrounds do), or only the automatic dimming and the malware scan? Recommended: automatic, with the owner able to hide it.
2. Default look for a client who uploads nothing: today's default, or an automatic pick of one built-in style from their theme? Recommended: today's default until they choose.
3. Allow SVG logos? Not now (a safe cleaner is needed first); PNG, WebP and JPG only.

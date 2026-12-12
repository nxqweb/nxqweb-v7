# Business template v2 (multi-page): PARKED, not used by the builder

Status (2026-12-03): a draft. The website builder reads `templates/business-v1` only (a test fails if the builder ever names this folder before the owner approves adoption). No client site uses v2. Plan and decisions: `docs/MULTI_PAGE_TEMPLATE_PLAN.md`.

## What is different from v1
- Four real pages: `index.html` (Home), `services.html`, `about.html`, `contact.html`. Each has its own address, its own heading and its own title and description (made from the page name and the business name, or set per page in `site.config.js`).
- `site.config.js` has a `pages` list that switches pages on or off. Home and Contact are always on. Starter: Home, Services, Contact (about text lives on Home). Growth and up may switch About on. File names are fixed inside `app.js`, never read from config.
- The menu is built from that list: links to pages that are switched off are hidden, the page you are on is marked, and the menu stays visible on a phone (v1 hides it, which is fine for one page but not for several).
- `contact.html` is the only page with `id="contact"`: the lead form (`lead-form.js`) and the assistant's "Go to the contact form" link both depend on that.
- The logo and background support, the colour modes, the themes and the privacy and accessibility pages are the same as v1. `lead-form.js`, `analytics.js` and `a11y.css` are byte-for-byte copies of v1 (a test fails if they drift).

## Not done yet (the builder side, each gated)
1. The builder copies a fixed list of files; it must copy the pages that are switched on and never the ones that are off.
2. The static-SEO step must run once per page (real title, description, share tags in the saved HTML) and a sitemap must list every page.
3. The static menu in each page lists all four pages; at build time the links to switched-off pages must be removed from the saved HTML (the script hides them in a browser, a crawler does not run it).
4. The planner must read the page list from this file and cut to the plan's limit (it already always keeps Home and Contact).

## Proof
- Offline (CI): `npm run test:business-template-v2`, with a break-it control run `npm run test:business-template-v2-control`.
- Real browser (not CI): `node scripts/manual/business-v2-e2e.mjs`.
- Builder side is written and parked: `docs/drafts/function-patches/build-business-website.multi-page.patch` with `supabase/functions/_shared/multi-page.mjs` (`npm run test:multi-page-builder`).

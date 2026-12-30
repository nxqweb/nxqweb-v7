# Multi-page Business template: plan (written 2026-12-03). STATUS 2026-12-03: step 1 and 2 BUILT as a parked draft; nothing adopted, applied or deployed

Owner ask (2026-12-02): the Starter site must have at least 3 pages, not one. The owner said "whatever you recommend, we can optimize later", so this plan picks a direction and keeps every step reversible. Nothing here changes the live public wording; the plans page stays honest ("Premium one-page website") until the pieces below are live and proven.

## 1. What is true today (read from the repo on 2026-12-03)
- The Business template (`templates/business-v1`) is ONE `index.html` with scroll sections (hero, services, recent work, about, contact). The planner may suggest page NAMES (Home, About, Services, Reviews, Service Areas, Contact) but the template does not build separate pages for them.
- The builder (`supabase/functions/build-business-website/index.ts`) copies a fixed list of six files (`index.html`, `app.js`, `styles.css`, `lead-form.js`, `analytics.js`, `assistant.js`) from `templates/business-v1` at the branch named in the function secret `NXQ_AUTOMATION_SOURCE_REF`. A new HTML page is therefore invisible to the builder until the list changes.
- The static-SEO helper (`_shared/static-seo.mjs`) writes the real title, description and share tags into ONE file (`index.html`). It would need to run once per page, each with its own title and description.
- Page limits come from the plan's access limits (`core_pages`), and the page planner cuts its suggestion to that number (`_shared/page-plan.mjs`, always keeping Home and Contact).
- Finding F10 still applies: a push to the branch the builder reads changes the NEXT client build with no gate. A multi-page template must therefore NOT be placed in `templates/business-v1` until it is ready to adopt.

## 2. Recommendation (Option A of three)
**Option A (recommended): a real multi-page template as a NEW folder `templates/business-v2`, adopted per client later.** Separate HTML files, one shared header, footer, style sheet and script set, one real title and description per page, and a sitemap that lists every page. Nothing existing changes until the owner approves adoption, because v1 keeps working for every current client.
- Starter: 3 pages (Home, Services, Contact). About text lives on Home. Growth: up to 5 (adds About and one of Reviews or Service Areas). Intelligence: up to 6. Enterprise: by request. These are proposed numbers for the owner to confirm; the database limits (5, 12, 25) are ceilings, not promises, and the wording must follow what is built.
- Why separate files and not "pages" inside one file: search engines and share previews read a real address and a real title per page. In-page tabs would LOOK like three pages and still be one page for search, which is the exact kind of promise the tier audit warned about.

**Option B: keep v1 as one page and make it richer.** Cheapest, but it does not give the owner what was asked (at least 3 pages). Not recommended.

**Option C: three sections presented as pages on one address (hash links).** Looks like pages, behaves as one. Rejected for the reason above.

## 3. What gets built (all as a parked draft, in this order, each with tests and a break-it control run)
1. `templates/business-v2/` (new, not read by the builder): `index.html`, `services.html`, `contact.html`, optional `about.html`, shared `styles.css` and scripts; the logo and background support from v1 carries over unchanged.
2. A page manifest in `site.config.js` (the list of pages, their file names, their titles) so the builder and the planner read one source of truth.
3. Builder patch (parked): copy the manifest's files, run the static-SEO helper per page, write a sitemap with every page, keep v1 behaviour for clients not on v2.
4. Planner patch (parked): page names come from the manifest; the cut to the plan limit keeps Home and Contact (already true).
5. Tests: a page-count test per tier, a link-check across pages, a real-browser test (header, footer, active page, phone width), a sitemap test, and control runs that break each rule.
6. Wording (last): the plans page changes only after a real v2 build is proven on a disposable client (same rule as the logo and background).

## 4. Gates and cost
- Building the folder, tests and parked patches: free, local, no gates.
- Adopting it: a function deploy (all 45 functions, 0 Netlify credits), a guarded run that needs the owner's typed phrase and Approve click, a proof build on a disposable client, and one site deploy (15 credits) only for the new plans-page wording.
- Switching a client to v2 is a per-client decision; a client already on v1 is never changed silently.

## 5. Open owner decisions (Option A / B / C each when we get there)
1. Page set per tier (the proposal in section 2).
2. Do existing clients move to v2, or only new clients?
3. Should the About text stay on Home for Starter, or is a separate About page more important than Services?

## 6. Risks
- Template drift: two templates (v1 and v2) to maintain until v1 is retired. Mitigation: v2 starts as a copy of v1's shared pieces and the tests run against both.
- Builder file list is fixed today; forgetting a page would silently publish a site with dead links. Mitigation: the link-check test runs on the built output, not on the source.
- Search listing is slow to change for existing sites; that is why existing clients are not moved silently.

## 7. Status log
- 2026-12-03 (owner chose Option A with the proposed page counts; "whatever you recommend"): `templates/business-v2/` built as a PARKED draft (four pages, page list in `site.config.js`, menu that stays visible on a phone, per-page title and description). The builder still reads only `templates/business-v1` (a test fails if that changes). Proof: `npm run test:business-template-v2` (offline, in CI), its break-it control `npm run test:business-template-v2-control` (23 broken rules, each turned the test red), and a real-browser run `node scripts/manual/business-v2-e2e.mjs` (all checks green: Starter 3 pages, Growth 4, Services-off edge case, phone width, logo on an inner page, lead form only on Contact).
- Found while building: v1 has a bug where a business with no phone or no email still shows a dead "Call now" or "Send an email" button (the button style overrides the hidden attribute). Finding F11, FIXED in v2 and in v1 on 2026-12-03 (owner said "do it"): one added CSS rule, the five public example pages regenerated, proven in a real browser (the buttons went from display flex to none) and guarded by the v2 test plus its control run. Because the builder reads v1 from the safe branch (finding F10), the next client build picks the fix up; it is additive and changes nothing else.
- Still to do (builder side, each gated): copy the pages that are on, run the static-SEO step per page, write a sitemap, remove links to pages that are off from the saved HTML, make the planner read the page list. Then a proof build on a disposable client, then the plans-page wording.
- 2026-12-03 (builder side, PARKED): `supabase/functions/_shared/multi-page.mjs` (pure rules: page choice per tier, files to copy, per-page SEO, menu cleanup, sitemap) and the parked patch `docs/drafts/function-patches/build-business-website.multi-page.patch` (applies cleanly, adds no secret, keeps v1 as the default). Proof: `npm run test:multi-page-builder` (offline, in CI) and `npm run test:multi-page-builder-control` (25 broken rules, each turned the test red). Not applied, not deployed.
- 2026-12-04 (planner side, PARKED): `docs/drafts/function-patches/prepare-build-plan.multi-page.patch` (approval card lists the real page set per tier; new plans marked `business-v2`; applies cleanly, Deno type check passes). Proof: `npm run test:multi-page-planner` (+ control, 10 broken rules). Apply only together with the builder patch.
- Still open: writing the sitemap at promotion (final address unknown at build time); a page switched off on an existing v2 site leaves its old file in the client repo; who sets `website_template` per client (owner decision); a proof build on a disposable client; plans-page wording last.
- 2026-12-04 OWNER DECISION (Option A): the multi-page template is for NEW clients only; existing clients stay on v1 and are never moved silently. Applying both parked patches (builder + planner) together is the switch, and it stays gated (function deploy + proof build on a disposable client first).


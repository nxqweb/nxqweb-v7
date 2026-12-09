# Tier promise and premium-build audit (2026-12-02)

Owner ask: "make sure it will build websites premium, and that everything I say I offer, it offers, per tier, so it starts making money when we launch."
This refreshes `docs/PROMISE_AUDIT.md` (2026-10-05). Read-only audit: no source, template, migration or function was changed by it.

**How it was done and its limits.** Every public tier promise in `src/lib/productCatalog.ts` was traced to the code that delivers it (database entitlements, build functions, template, portal pages).
The real template (`templates/business-v1`) was rendered in a real browser with the four fictional demo configs at laptop and phone width (no console errors, no sideways scrolling).
Limits: this reads code and fictional demos. It does NOT prove anything with a real client's data, a real live site, real traffic or the AI key (not plugged in). The ten clean QA runs remain the only end-to-end proof of the pipeline.

## Verdict in one table
| Promise | Starter | Growth | Intelligence |
|---|---|---|---|
| Premium look | Partly (clean and fast, but every site is the same layout) | Partly | Partly |
| Page count as worded | **Not delivered as worded** | **Not delivered as worded** | n/a (inherits) |
| Hosting, SSL, maintenance | In code | In code | In code |
| Mobile-first | Delivered (checked at phone width) | Delivered | Delivered |
| Basic SEO | Partly (see F3) | Partly | Partly |
| Lead form and portal, update requests | In code | In code | In code |
| Local SEO structure | n/a | Partly | Partly |
| Click, scroll, page summaries | n/a | In code, tier-gated | In code, tier-gated |
| Automatic monthly report | n/a | In code, depends on F4 | In code, depends on F4 |
| Heat-point data (heat map "coming") | n/a | n/a | In code, consent-gated, wording is honest |
| Funnel and lead-source insights | Given to ALL tiers (owner decision), listed only under Intelligence | same | Delivered |

## Findings, most important first
**F1. The page promise is not what gets built (High).** Public wording: Starter "1–3 page website", Growth "up to 5 core pages". The database page limits are 5 (Starter), 12 (Growth), 25 (Intelligence) (migration 243), so they disagree with the wording.
More important: the template is ONE scrolling page (hero, trust strip, services, work photos, about, contact) plus Privacy, Terms, Accessibility and a 404. The build plan lists page names (Home, About, Services, Reviews, Service Areas, Contact), but the template never turns them into pages
(`pageStrategy` is stored, nothing renders it). So all three tiers get the same one-page site, and "up to 5 core pages" cannot be shown to a Growth client. This is the most likely thing to cause a refund request.
*Fix (owner decision, Option A / B / C below).*

**F2. The plan can drop the Contact page for Starter (Low to Medium; plan record only).** The planner suggests up to 6 names; Starter is cut at 5, and the cut removes the LAST one, which is Contact (a trade business with 5 or more services). The template still has a contact section, so the visitor is not affected, but the plan the owner and the AI Desk read is wrong.
*Fix:* keep Contact and Home always, cut other names first (small, local, testable).

**F3. The saved page has placeholder text until JavaScript runs (High for SEO and link previews).** The HTML file ships with the title "NXQX-Business Site", a generic description, "Your Business" and an empty services list. Real content, Open Graph tags and the business structured data are written in the browser by `app.js`. Search engines that run scripts will see the real page eventually; chat apps and social networks that make link previews, and any crawler that does not run scripts, will show the placeholders.
The build only writes the "hide from search" and light-mode switches into the HTML. "Basic SEO foundation" is therefore only partly delivered.
*Fix:* write the real title, description and Open Graph tags into the HTML at build time (a small pure function like the existing one, with a test). Changes a build function, so it needs a guarded deploy and a QA run.

**F4. "Automatic" depends on a staging-only scheduler (High before launch).** The 5-minute wake-up of the Edge-function lanes (website builds, maintenance, monthly reports) is a GitHub Actions schedule named "Staging Worker Dispatcher", tied to the `nxq-staging` environment. The handoff already records that its scheduled run on `main` fails and the owner dispatches by hand. Before real clients: a production dispatcher that does not rely on a best-effort GitHub schedule (GitHub documents that scheduled workflows can be delayed and are paused on repositories with no recent activity; verify the current rule). Candidate fix: a database-side schedule that calls the functions, set up with the production project. Gated (workflow files, external services, secrets); needs the owner's decision.
Every "automatic" promise (monthly report, maintenance, build queue) rests on this.

**F5. Premium: clean but templated (Medium).** Seen in the browser: strong type, good spacing and contrast, fast, no errors, no sideways scroll. But:
- Every client gets the same layout. There is no logo slot, no hero photo slot and no reviews or testimonials section (the plan even lists a "Reviews" page).
- The two floating hero cards carry fixed text ("Clear services", "Simple next steps") for EVERY client, so a real site shows filler there. On phone width the second card covers the first card's description (measured 67 px overlap).
- The About panel shows a large faded "NXQX-Web" watermark in place of the client's own photo or brand.
- Only one industry (tree services) has hand-written copy. Without the AI key, other industries get default copy built from what the client typed, and the default blue theme (the theme is chosen from the AI plan; otherwise the owner picks by hand, as decided). So the AI key is a quality lever, not only a convenience.
- Four themes, all dark by default (a light mode option exists).
*Fix (free, local, parked until deploy):* take the hero card text from the client's own services, add logo and hero-photo slots, add a reviews section fed by the reviews collector, remove the watermark when no photo, fix the phone overlap, and add two or three more layouts or industry presets. Template changes are fetched from the repo at build time, so check with the owner how they reach live builds before promising a date.

**F6. Tier differences are thin (Medium, product).** Funnel and lead-source insights are open to every tier (owner decision recorded in the October audit), page counts do not differ in practice (F1), and the monthly report is listed under Growth and Intelligence. What truly differs between Growth and Intelligence today is heat-point data and the monthly improvement suggestions. Worth a pricing-page review before launch so each step up has a visible reason.

**F7. Monthly report is "in code", not proven live (Low, honest limit).** It runs through the same scheduler as F4 and has only been exercised locally and on staging. Prove it on one real live site before selling it as automatic.

**F8. Items that check out.** Web Pro "available now" (lead dashboard, monthly report, review link, QR and printable card) all have code and pages. Locations (Enterprise) has its page and a location-pages builder. Tier gating for analytics, click and scroll tracking and heat-point data is enforced both in the database entitlements and in the generated site config. The Intelligence wording about the heat-map "coming" is honest. The planned families (Booking, Menu, Property, Membership) are correctly shown as planned or by request.

## The one-form journey (what is proven and what is not)
Signup, intake form, owner review, build plan, build, preview, approve, promote: proven end to end by the ten clean QA runs on staging. Not proven: a real client's own photos and logo flowing into the site (no logo slot, F5), AI-written copy (no key), and automatic scheduling in production (F4).

## Update 2026-12-03: F2, F3 and the scheduler findings worked on (all parked, nothing deployed)
- **F2 (Contact page dropped from the Starter plan list):** fixed as a parked patch with a test that first reproduces the bug (`prepare-build-plan.page-order.patch`, `_shared/page-plan.mjs`).
- **F3 (placeholder title and description in the saved page):** fixed as a parked patch (`build-business-website.static-seo.patch`, `_shared/static-seo.mjs`). The template's own script was changed (committed) so it never adds a second copy of the share tags or structured data. Proven in a real browser with scripts on and off. The template also lost the line "built from the approved NXQX-Web intake", which every visitor of every client site could read.
- **F9 (NEW, high): two background workers are never woken by anything** (`apply-business-change-request`, `build-business-location-pages`). Details, the guard test and the parked two-line fix: `docs/PRODUCTION_SCHEDULER_PLAN.md`.
- **F4 (production scheduler):** a plan with options and a recommendation, `docs/PRODUCTION_SCHEDULER_PLAN.md`. Needs the owner's decisions; not built.
- Still open: F5 (more premium: reviews section, more industry presets), F6 (tier differences), F7 (prove the monthly report on a live site).

## Update 2026-12-02 (same day): Option A applied
The public page wording was changed to match what exists and the logo and background support was started; see `docs/BUSINESS_SITE_BRAND_PLAN.md`. F1 is resolved for the wording (the single-page template is now described honestly); F5 is partly addressed (letter mark, hero cards, logo and background slots in the template). F2, F3 and F4 are still open.

## Decisions needed (owner)
1. **Page promise (F1).** Option A (recommended now): reword the public promise to what exists (one polished page with the sections you choose, plus legal pages) and keep "more pages" as a Growth or Intelligence upgrade that is built later; zero code, fully honest. Option B: build a real multi-page template (Home, About, Services, Reviews, Service Areas, Contact) and enforce 3 / 5 / more per tier; the biggest piece of work and it needs a new QA round. Option C: first make the single page excellent (F5), then add a second template for multi-page, so launch is not blocked.
2. **Scheduler (F4).** Which production dispatcher, and when the production project exists.
3. **AI key priority (F5).** Treat the AI key as needed for launch quality, not optional, even in manual mode?

## What can be built now without any gated action
F2 (planner order, with a test and a control run), F5 template polish as a parked patch with real-browser checks, and a build-time HTML title and description function for F3 (source and test only; deploy later). None of these changes the proven pipeline until the owner approves adoption, a guarded deploy and a QA run.

**Update 2026-12-04 (F5, About watermark):** checked in a real browser on the live Northline example: with JavaScript the About mark shows the business's own first letter ("N"), not "NXQX-Web". Only with JavaScript off does the decorative placeholder text "NXQX-Web" remain (it is `aria-hidden`). So this part of F5 is resolved for normal visitors. A reviews section and the remaining presets are still the open parts of F5 (the presets were added in source on 2026-12-03).


## Update 2026-12-10: cost sheet template
`docs/TIER_COST_SHEET_TEMPLATE.md` is the empty structure for checking each tier's cost against its price. It holds no numbers on purpose (public repo); the filled copy lives privately with the owner. Nothing in this audit changed state.

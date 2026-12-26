# NXQX master plan: one organized map (written 2026-12-09)

**Plan only. Nothing in this file is built, applied, deployed or switched on.** It pulls the owner's whole vision into one place and lines it up with what the repository really contains.
This repository is public: no prices, no margins, no personal details, no step-by-step description of an unfixed weakness. Money detail and the private tier sheet live with the owner.
Where a fact about an outside company or a law is written below, it is marked (unverified) and must be re-checked from the source before anything depends on it. Not legal advice.

Status words: BUILT (in the repo, tested locally), LIVE (deployed), PLAN (a document only), NOTHING (not in the repo).

## 0a. Update 2026-12-09 (same day): decisions taken and first pieces built
Owner asked to do it all; recommended answers were used for D1 (worldwide, local and creators first: `NORTH_STAR.md` updated), D2 (Shop / Shop + Stores / Mega Catalog), D3 (up to three languages per site, first list of eleven), D4 (hold every build). Built, tested with planted-bug controls, NOT wired in or deployed: `_shared/content-safety.mjs` (W2) and `_shared/site-languages.mjs` (W1). Designs written: `W2_TRUST_AND_SAFETY_DESIGN.md`, `W1_LANGUAGES_DESIGN.md`, `W3_STOCK_AND_SPOTS_DESIGN.md`. D5 to D7 are still open. Also built, not live: the language switcher in the v2 template (see the handoff).

## 0. How to use this file
1. Section 1 says where we really are. Section 2 is the vision as a list of workstreams (W1 to W12), each with: goal, today, gap, first safe step, and what is gated.
2. Section 3 is the order. Section 4 is the list of decisions only the owner can make. Section 5 holds copy-paste starter messages for new chats.
3. Hard rules still apply: no deploys, migrations, secrets, billing, production actions or deletions without the owner's explicit go (`CLAUDE.md`).

## 1. Where we are (checked against the repo on 2026-12-09)
| Area | State |
|---|---|
| Business websites (the launched family) | BUILT and staged. Starter 3 pages, Growth 5, Intelligence 6, Enterprise unlimited (`TIER_PAGE_CAPS`). Page-specific SEO tags written into each saved page. |
| Look options | BUILT: two styles, gentle scroll reveal, four logo placements, background styles incl. photo, creator links section. NOTHING: 3D. PARKED: scroll-scrubbed video. |
| Languages | NOTHING. The site template is fixed to `lang="en"`; booking defaults to Pacific time. Currency fields already exist on products and orders (default USD), so money is not hard-coded. |
| Commerce | BUILT locally: products, variants, inventory movements, orders, storefront at `/store/<slug>`, 14 client pages. Menu is a "Menu only" mode of a store. NOTHING: stock per location, aisle or spot. |
| Multi-location | BUILT for Business sites (locations, per-location services and pages, add-on). Not for commerce stock. |
| Booking | BUILT as a scaffold plus booking requests (migrations 188 and 283); the planned test list names double-booking and time zones. Not live; whether the tests fully prove no double booking has not been re-checked in this plan. |
| Property | NOTHING beyond catalog wording. |
| Membership | BUILT as a list tracker only (migration 284, page `/client/members`): tiers, members with status and renewal date, member-only products, CSV export. It does not charge, email, issue passes or check anyone in. (Corrected 2026-12-10: an earlier version of this table wrongly said NOTHING.) |
| Receptionist | PLAN only (`AI_RECEPTIONIST_PLAN.md`). A no-AI site Q&A assistant is BUILT, not applied. |
| Content safety | Only file malware scanning (client uploads) and outreach compliance helpers exist. NOTHING scans what a site says or sells. |
| Positioning text | `docs/NORTH_STAR.md` still says the product is for local and small businesses. See decision D1. |

## 2. The workstreams

### W1. Regions and languages
**Goal:** a client picks a region and language and gets a site in it; visitors can switch between up to three languages.
**Design (recommended):**
- One site, up to three languages (the client's own words for each; machine help is a draft, a human checks it). Each language gets its own address path (for example `/es/`) so search engines can index each one, with correct `lang` and `hreflang` tags. Arabic needs right-to-left layout.
- Language choice for a visitor: show a visible switcher on every page; on a first visit, suggest the language from the browser's language setting and remember the choice. Do NOT force a redirect based on the visitor's location or server: it is unreliable, hurts search visibility and can annoy people.
- "A site for Spain, one for Mexico" means region-specific wording, currency, contact details and legal pages, not only translation. Treat region as a second setting next to language.
- First languages (a starting list, pick by where you will sell first): Spanish, Portuguese, French, German, Japanese, Chinese, Korean, Arabic; then Russian and Hindi. The portal itself is translated last.
**Today:** nothing. **First safe step:** a design note for the template (language folders, tags, right-to-left, switcher) and a list of the template words that need translating. No code until the owner picks regions.
**Real costs of going abroad (check each from the source, unverified):** which payment methods and payouts work per country, tax and invoice rules, privacy law per country, support hours, and who reads a translation for mistakes.

### W2. Trust and safety (illegal products, content and promotion)
**Goal:** the platform does not host illegal or prohibited material, and a human stays in the loop.
**Design (recommended):**
1. **Acceptable Use Policy** (written with a lawyer) listing what is prohibited. Clients agree to it at signup; it reserves the right to hold, remove or end a site.
2. **Check before publish:** every build is scanned (simple rules first, then an AI check once a key exists) on the text, product names and descriptions, links and, later, uploaded images. Result: pass, or HOLD. A held site is not published until a person reviews it. The owner sees the reason, the exact flagged text and can approve, ask the client to change it, or end the site.
3. **After publish:** re-scan on every change; a way for the public to report a site; an owner queue for reports.
4. **Evidence and records:** keep what was flagged, when, who decided and why; handle it under the privacy inventory.
5. **Law enforcement and mandatory reports:** do NOT build an automatic "send to the FBI or CIA" feature. Reasons: AI makes mistakes, and an automatic accusation of a real person can cause serious harm and legal exposure; the CIA is not an intake point for this; and the right recipient depends on the kind of material and the country. My understanding (unverified; a lawyer must confirm) is that US online providers must report apparent child sexual abuse material to the National Center for Missing and Exploited Children's CyberTipline, and that other crimes follow other routes and legal requests. The safe design is: automatic flag, a person confirms, the owner follows a written procedure drawn up with a lawyer, including what to preserve and who to call.
6. **Product rules:** a short list of what a shop may not sell (for example weapons, drugs, counterfeit goods, regulated items without a licence), cross-checked against the payment provider's current prohibited-business list (unverified, read it) because a provider can freeze a payout.
**Today:** NOTHING for content. **First safe step:** draft the policy outline and the HOLD flow as a design (no code), plus the lawyer question list (now written: `docs/LAWYER_QUESTIONS.md`). **Gated:** the migration for review queues, the AI scan (needs a key), any deploy.

### W3. Commerce ladder (three levels, names to choose)
Working names, pick better ones in D2:
| Level | Who | Key feature |
|---|---|---|
| **Shop** (online only) | a candle maker, an online brand | products, variants, stock count, orders, no building |
| **Shop + Stores** | a business with one or more physical places | stock per location, public "where to find it" (section or aisle), private storage spot |
| **Mega Catalog** | a big retailer | very large catalogs, aisle and bay maps, import feeds, fast availability lookups, staff roles |
**Questions at setup:** "Do you have a physical place?" If no, level 1. If yes, "How many?" and "Do you want customers to see where an item is?"
**Stock model (design):** item, location, spot. A spot has a public label (for example "Aisle 7") and an optional private label (for example "Back storage, shelf C"); only the public label is shown. A sale takes stock from that location automatically in the same database step as the order, and repeating the same order message can never take stock twice. Manual changes (count, theft, damage, received stock) need a reason and are logged. Out of stock hides the buy button for that location; low stock raises a notice and goes into a reorder list.
**Today:** online stock and inventory movements exist; nothing per location. **First safe step:** a design for the location and spot tables and a CSV import format, tested on paper against the existing movement rules. **Gated:** the migration.
**Honest limit:** for a big retailer, "scan and buy updates the aisle" means integrating with the store's own register or inventory system, which is a per-customer project. Plan it as an Enterprise pilot with one real customer, not a self-serve feature.

### W4. Booking
**Goal:** nothing is ever double booked. **Design:** the database itself refuses two bookings for the same person or room at overlapping times, in the business's own time zone, including clock changes. **Today:** scaffold and requests built; not live. **First safe step:** read the existing booking tests against this list and list what is not proven. **Gated:** apply and deploy.

### W5. Menu and supplies
**Goal:** a restaurant logs that it ran out of something and the menu updates itself. **Design:** link menu items to ingredients or supplies; "out" hides every dish that needs it; low-supply notices and a "to order" list; a daily summary in the portal. **Today:** menu mode exists for a store (view-only items). **First safe step:** design for supplies and dish links. **Gated:** migration.

### W6. Property and listing sites
**Goal:** property sites with listings and inquiries. **Honest state:** NOTHING built. **On Zillow:** my understanding (unverified, read their current developer terms) is that Zillow does not give every company open access to its listings; access is limited to approved partners. The usual safe routes are: listings the agent enters or uploads (CSV), a licensed real-estate data feed through the broker or an approved provider, or a link-out. **First safe step:** a one-page options note. Decide after real demand (D6).

### W7. Memberships and digital passes
**Goal:** a gym or club gives members a pass on their phone. **Design v1:** member signs up by email, gets a pass page with a QR code and a verification number; staff open a check-in page that confirms the pass is valid and not expired. **Later:** phone wallet passes (Apple and Google both have their own requirements and accounts; unverified, read them) and tap-to-enter, which needs hardware and is out of scope for v1. **Today:** a member LIST exists (migration 284); no pass, QR code or check-in. See `docs/W7_MEMBERSHIP_PASS_DESIGN.md`. **Gated:** migration and any account or key.

### W8. Portal layout (tabs)
Based on the current client hub (project stage, health, billing, action center). Proposed top tabs, shown only for what the client has:
**Website** | **Shop** (Products, Stock, Orders, with a location switcher) | **Bookings** | **Members** | **Assistant** (Q&A and receptionist) | **Reports** (the AI daily summary) | **Settings**.
**First safe step:** a clickable layout sketch in a new doc or a design page, no change to the live portal. Any portal change needs the Netlify site deploy.

### W9. Receptionist and AI summary
Plan exists. Links to leads, bookings and the website. A daily summary (what happened, what needs you, low stock, new bookings) is one report assembled from data we already hold. Needs the AI key and the paid plans. Plugging in a client's own AI account is a later, optional plugin; keep NXQX's own summary as the default so the product stays self-contained.

### W10. Tiers: is each one worth it?
**Rule:** each step up must give something a client can name, and cost us what we can cover. **First safe step:** build a private tier sheet (what each tier includes, what each costs us per client, what extra work it triggers: AI, voice minutes, translation, storage, support). The repo's `TIER_PROMISE_AUDIT_2026-12.md` already checks promises against the code; extend it, keep numbers out of this public repo. The margin target is checked only against that sheet.

### W11. Look and feel options
**Update 2026-12-09:** owner wants to test story-scroll now. A standalone prototype is in `docs/prototypes/story-scroll/` (not connected to any client site). It draws a scene from the scroll position (no video file), falls back to plain text for reduced motion, and makes no network requests. Real footage, a size budget and a slow-phone fallback are still open (see its README).
**Demand signal that already exists:** clients can request a different product or tier from their portal (`client_plan_change_requests`, owner page `/owner/plan-changes`). Use what people actually ask for to choose which families (Booking, Menu, Property, Membership) to build first, instead of guessing.
Already built: styles, scroll reveal, logo and background choices. To decide: story-scroll and 3D (D5). Any heavy effect must stay fast on phones and must not break accessibility or the safe-link rules.

### W12. Housekeeping that keeps it all lined up
Update `NORTH_STAR.md` (D1), keep one handoff, keep tests with planted-bug controls, keep the public-repo rule.

## 3. Order (nothing here starts without the owner's go)
1. **Now, no money:** this plan; the policy outline and review flow design (W2); the language design (W1); the stock and spot design (W3); the private tier sheet (W10); portal layout sketch (W8).
2. **After the paid plans:** clean test data, scheduler, receptionist, AI summary (W9).
3. **Before the first non-US client:** lawyer review (W1, W2), payment and tax checks per country.
4. **Build order when building resumes:** W2 review flow, then W1 languages, then W3 Shop + Stores, W4 booking proof, W5 menu, W7 memberships, W6 property last.
5. **Enterprise pilots (Mega Catalog, big retail integrations):** only with a real paying pilot customer.

## 4. Decisions only the owner can make
- **D1. Positioning.** Update `NORTH_STAR.md` from "local and small businesses" to a worldwide positioning? Option A: yes, rewrite it now. Option B: yes, but keep local as the launch focus. Option C: leave it.
- **D2. Commerce level names.** Option A: Shop / Shop + Stores / Mega Catalog. Option B: Online Shop / Store Shop / Retail Catalog. Option C: your own.
- **D3. Language scope for v1.** Option A: three languages per site, a first list of eight. Option B: two languages per site, three to start. Option C: one language per region site, no switcher.
- **D4. Trust and safety.** Option A: hold-before-publish for every build (safest, slower). Option B: hold only when flagged (faster; more risk). Recommended: A until volume makes it a burden.
- **D5. Heavy effects.** Story-scroll and 3D now, later, or never. **Settled 2026-12-10 (owner accepted my pick): B, later.**
- **D6. Property.** Wait for demand, or pilot with CSV-entered listings. **Settled 2026-12-10 (owner accepted my pick): A, wait for demand.**
- **D7. First region to open.** Pick one or two; the rest follow after lawyer and payment checks. **Settled 2026-12-10 (owner accepted my pick): US first, then Spanish-speaking regions.**

## 5. Copy-paste starters for a new chat
- "Read `CLAUDE.md`, `docs/NXQ_RUNTIME_HANDOFF.md` and `docs/MASTER_PLAN.md`. Write the W2 trust-and-safety design (policy outline, hold flow, lawyer question list). Plan only, no code."
- "Read the same three files. Write the W1 language design for the multi-page template (folders, tags, switcher, right-to-left, word list). Plan only."
- "Read the same three files. Write the W3 stock, location and spot design with a CSV import format. Plan only."
- "Read the same three files. Build the private tier sheet structure (empty of numbers) and extend `TIER_PROMISE_AUDIT_2026-12.md`."
- "Read the same three files. Sketch the portal tab layout (W8) as a standalone design page; do not touch the live portal."

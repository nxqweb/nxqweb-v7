# Workflow and tier fit audit (written overnight, 2026-12-15)

Owner ask (2026-12-14, going to bed): look at the whole workflow, line up every tier and product, and point out anything that does not fit together, even if it only looks suspicious. **Read-only audit: no source, migration, function or setting was changed by it.**

**How it was done, and its limits.** Read the catalog (`src/lib/productCatalog.ts`), the product and entitlement migrations (026, 130, 246, 265), the portal routes and switches (`src/App.tsx`, `src/lib/*Config.ts`, `src/lib/quickLinks.ts`, `src/lib/productFlow.ts`), the plan-change screen, and crawled 13 public routes of the live staging site in a real browser at phone and laptop width. It did NOT read the live database, so anything marked "check the database" needs the owner's read-only SQL in `docs/MORNING_PLAN_2026-12-15.md`. No prices are repeated here on purpose (public repository); the public tier prices live in the catalog.

## 1. The big one: the data model is "one product and one tier per client", not "one subscription per product"

- `clients` and `projects` each carry ONE `product_family_id` and ONE `product_tier_id` (migration 026).
- The client plan screen (`ClientPlanManagement.tsx`) lets a client request a CHANGE from one family and tier to another. It is a switch, not an add-on. There is no way in the code for one client to hold, say, Business Starter AND Booking Starter at the same time.
- Entitlement rows (`nxq_tier_entitlements`, migration 130 onward) exist for the **business** family only. No rows exist for booking, commerce, menu, membership or any other family. The access function `client_feature_access` (migration 246/265) already answers "does this client's family and tier include this feature?", so the machinery for gating exists; it is just not used by the booking, members or places functions.
- Monthly price rows: migration 026 seeds prices for the business family only; every other family's tiers are seeded as "Pricing in development". A later migration may have changed that: check the database (SQL in the morning plan).
- No public page says how pricing works when a business wants two products. The plans page shows one tier list; the home page says "One system".

**Why it matters.** The owner's intended model (a separate subscription per product, so two products means two subscriptions) is not what the data model supports yet. Before a real client buys a second product, decide how it is represented. Options are in `docs/PRODUCT_GATING_DESIGN.md`.

## 2. Product by product: what exists, what is switched on, what is gated

| Product (catalog status, card wording) | Screens in code | Switch state in source (deployed 2026-12-14) | Gated by the client's product? |
|---|---|---|---|
| Business ("available now") | Dashboard, leads, changes, analytics, funnel, reports, SEO, locations | on | Tier features gated in the database (analytics, tracking, reports) |
| Booking (status planned, card says "early access, request-only") | `/client/booking`, public `/book/<name>` | ON for everyone | **No.** Any client with a project can open it. Decision G1: fine for staging test clients only; blocker before real clients |
| Commerce (planned, "available by request") | Store setup, products, orders, live store, usage, places (hidden) | store screens on; places hidden (switch null) | Mostly by having a store workspace, not by an entitlement row. Check before any real client |
| Menu (planned, "available by request") | **None found** | n/a | n/a. A card promises digital menus; no menu screens exist |
| Membership (planned, "specialized system") | `/client/members` | ON for everyone (gateway is always created) | **No**, same pattern as Booking |
| Multi-Location (planned, "specialized system") | Business locations page | on | Enterprise-tier feature in the database |
| Property (planned, "in development") | none | n/a | n/a, honest card |
| Receptionist ("coming soon") | `/client/receptionist`, `/owner/receptionist` | hidden (null) | n/a |

Findings in that table:
- **A1 (high before real clients):** Booking and Members are open to every client. One global switch, not a per-client check, in the screens and in the database functions.
- **A2 (medium, wording):** the **Menu** card says "Available by request" but there are no menu screens, no setup page and no tier features. Either reword it ("in development") or build something small. Same promise-audit rule as the page-count fix: nothing is promised until it exists.
- **A3 (low):** the catalog `status` ("planned") disagrees with the card eyebrow ("Early access, request-only", "Available by request") for Booking, Commerce and Menu. The eyebrow is what visitors read. Decide which words are true and use one source.
- **A4 (low):** the Booking card says reminders and confirmations "are planned". True today: the owner confirms an appointment on screen, but nothing messages the customer ("tell them yourself"). Keep the wording until a message goes out.

## 3. Tier ladder: Starter to Intelligence to Enterprise

- Starter, Growth and Intelligence differ mainly in analytics, tracking and reporting (database-gated and tested: `scripts/validate-tier-entitlement-contract.mjs`). What a visitor sees on the site is the same one-page layout in all three (finding F1 and F6 of `docs/TIER_PROMISE_AUDIT_2026-12.md`; wording already fixed, the thin difference remains a product point).
- **B1 (medium, confusing overlap):** the Enterprise tier is shown as a "from" price at the same level as the by-request **Web Pro** package ("from" the same amount). A visitor sees two different things starting at the same price. Decide how they relate (is Web Pro the entry to Enterprise, or a separate package?) and say so in one sentence on the plans page.
- **B2 (medium, wording in the database):** the database holds its own tier feature text. Migration 243 rewrote it with promises the public catalog deliberately does not make: Starter "up to 5 core pages", Intelligence "heatmaps, rage/dead-click and funnel analysis" and "A/B testing", Enterprise "CRM and custom integrations". The catalog says one polished page and a heat-map view that is "coming". The screens read the catalog, and a search of the source found nothing that displays the database text, so a visitor does not see it today. But anything that later reads it (an email, an owner page, a quote) would over-promise. Fix: make the database text match the catalog (a gated migration), or stop storing it. Verify what reads `product_family_tiers.features` first.
- **B3 (info):** one client = one tier means a client's tier is also their whole product. A business that wants Booking at one level and Business at another is not representable (section 1).

## 4. Workflow joins that do not line up

| Join | What does not line up |
|---|---|
| Signup to product | The signup stores the chosen family in the account metadata; the portal chooses wording from it (`productFlow.ts`) and says it "never gates anything". Booking and Commerce are not publicly selectable (status planned), so a booking client is created by hand or by plan change |
| Booking workspace to project | `ensure_my_booking_workspace` attaches to the client's newest non-cancelled project and ignores the project's family. A client with a Business project and a later project of another kind would get booking on whichever is newest |
| Booking confirm to the customer | The owner confirms; no message goes to the customer. Reminders and confirmations are explicitly later |
| Stock and booking to billing | No Stripe yet (decision A1: nothing opens before the hold ends). Per-product billing cannot be tested end to end until then |
| Plan change to entitlements | A plan change moves the client to another family and tier; entitlement rows exist only for business, so a client changed to another family would have no feature rows at all |
| Owner screens | 26 owner pages exist; the command center is the only entry. Some (commerce hub, usage, builds, reviews, store look, backgrounds) are separate pages with no grouping by product |

## 5. Pages and screens crawl (live staging, 13 public routes, phone and laptop)

No sideways scrolling, no images without alt text, no unnamed buttons or inputs, no page errors on any route.
- **C1 (low, SEO):** `/plans`, `/examples`, `/portal/login`, `/store/request` and `/book/<name>` share the home page title ("NXQX-Web by NXQX | Premium Managed Websites"). Only the About, Contact, Privacy and Terms pages have their own title. Per-page titles help tabs, history and search.
- **C2 (low):** an unknown address (`/nope-404`) and `/accessibility` return the home page with a success status. A visitor never sees a "page not found" message. Fine for now; a plain not-found page is the usual fix.
- **C3 (low):** the "storefront is not open yet" page has no main heading (h1) and the browser logs one refused request. Both are expected for a missing store, but the heading should exist.
- **C4 (low):** the public booking page for an unknown name says "This booking page is not open right now". Good wording. Verified.

Not crawled: signed-in client and owner screens (need accounts).

## 6. Things that look off but are probably fine (kept for completeness)

- The Netlify credit banner shows 71 left of 300; the billing period ends Dec 22. Builds are OFF.
- Supabase maintenance window 15 Dec 2026, 06:15 to 07:15 (recorded earlier): no applies or deploys then.
- The local booking test must use a client account; the admin account shows "settings could not be loaded" by design (no client workspace). The screen could say that in words (**D1, low**: the same message hides two different causes).
- Staging has no backups (Free plan). Booking test data is fake only.

## 7. Suggested order (my recommendation)

1. Finish today's booking test (`docs/BOOKING_STAGING_TEST_SHEET.md`).
2. Decide the gating model (G1 follow-up): `docs/PRODUCT_GATING_DESIGN.md`, Option A/B/C.
3. Decide how two products per business are represented and billed (section 1), then price rows for non-business families.
4. Fix wording mismatches (A2, A3, B1) in one batched change.
5. Small polish batch: per-page titles (C1), not-found page (C2), clearer "no client workspace" message (D1).

Open items are all owner decisions or small local changes; nothing here needs a gated step except the gating migration itself.

## 8. Status after the second overnight run (2026-12-15)

The findings above are kept as written; this section says what moved. Everything here is local code, tests and drafts; nothing was applied or deployed.

| Finding | Status |
|---|---|
| A1 Booking open to every client | **Drafted, not promoted:** `docs/drafts/migrations/25_client_products_and_booking_gate.sql` (per-client products; Booking refused without a Booking row; test clients keep theirs, decision G1). Proven by its sidecar test and a 29-mutant control run. Waits for the owner's pick in `docs/PRODUCT_GATING_DESIGN.md`. **Members is not gated by draft 25**; it follows the same pattern once the model is picked |
| A2 Menu card says "Available by request" | **Fixed:** the card now says "In development" (`src/lib/productCatalog.ts`) |
| A3, A4, B1 | Unchanged: owner wording decisions |
| B2 Stored tier text over-promises | Unchanged, and now visible in one place: `docs/TIER_MATRIX.md` section 4 (page counts 5/12/25 in the table are not read by the builder) |
| C1 Shared page titles | **Fixed:** per-page titles, one canonical link per page, private pages marked noindex (`src/lib/pageMeta.ts`, `scripts/test-page-meta.mjs`) |
| C2 Unknown address shows the home page | **Fixed:** a plain not-found page (`src/pages/NotFound.tsx`). The server still answers 200 (single-page app); the page is marked noindex |
| C3 Missing store page has no heading | **Fixed:** it has an h1 |
| D1 One message for two causes on `/client/booking` | **Fixed:** an account with no business workspace gets its own message; a client without Booking (after draft 25) gets "Appointment requests are not part of your plan" |
| Hero "Scroll" cue overlapped the text on small phones | **Fixed** (`src/styles/premium-v2.css`), checked at 320, 375, 390 and 1280 wide |

**Correction to section 1:** entitlement rows exist for the Business family AND for Commerce (four `commerce_storefront` rows, one per tier). Booking, Members, Menu and the receptionist have none.

**New findings from the tier matrix** (`docs/TIER_MATRIX.md`, generated by `node scripts/tier-matrix.mjs`, checked by `scripts/test-tier-matrix.mjs` in CI, the table pinned by the full-schema harness):
- **T1 (medium, fixed by draft 26):** the ladder breaks in 4 places. Growth has basic lead scoring and competitor opportunities; Intelligence and Enterprise do not. Nothing uses them yet. `docs/drafts/migrations/26_tier_ladder_fix.sql` adds the rows; not promoted (needs approval).
- **T2 (info, a checklist for later):** 28 higher-plan features have no check anywhere because nothing is built for them. Each needs its check the day it is built; the matrix test fails if code checks a feature that no plan has.
- **T3 (owner decision):** the monthly report is switched on for Starter in the table, while the plans page lists it from Growth. That gives more than promised (not an over-promise); decide whether Starter keeps it.
- **T4 (guarded now):** the website builder picks tracking by tier name in code; the matrix test fails if that list ever disagrees with the table.

**Onboarding walkthrough (code read, sign-up to journey):** sign-up deep links carry the family and tier, Enterprise goes to Contact, and the journey screen hides technical errors. One hardening added: journey links from the database are now limited to pages inside the app or an email link (`safeJourneyHref` in `src/lib/clientJourney.ts`, tested in `scripts/test-app-resilience.mjs`). Every link the database sends today already passes.

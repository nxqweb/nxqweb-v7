# Deploy day 2 plan (written 2026-12-03): everything parked since deploy day 1

**STALE NOTICE 2026-12-14:** the phases below were largely done on 2026-12-02 to 2026-12-08 (migrations 301/302, patches, dispatcher lanes, functions, one site deploy). The live card is `docs/DEPLOY_DAY_3_CARD.md`.

**STATUS 2026-12-03: NOTHING in this plan has been done.** It is a plan for the owner to approve step by step. Every step that touches Supabase, GitHub workflows, Netlify or a deploy is gated: Claude prepares, the owner types the phrase and clicks Approve, Claude reads the logs. Claude never clicks Approve, never types the phrase for the owner, and never works around a refusal.

**Verified facts (read from the repo and git on 2026-12-03):** the safe branch tip equals `origin`; staging is through migration 316 (316 applied 2026-12-17 in run #333, log read, dry run validated first by read-only run #332; earlier: 315 applied 2026-12-17 in run #331, log read, dry run validated first by read-only run #330; earlier: 312 and 313 applied 2026-12-16 in run #327, log read, dry run validated first by read-only run #326; earlier: 311 applied 2026-12-14 in run #324, log read, dry run validated first by read-only run #323; earlier: 310 applied 2026-12-12 in run #322, log read, dry run validated first by read-only run #321; earlier: 306, 307, 308 and 309 applied 2026-12-11 in run #319, log read, no error; earlier: 304 and 305 applied 2026-12-07 in run #315, log read, dry run validated first by read-only run #314; 303 applied 2026-12-04 in run #309; earlier 301 and 302 in run #305, verified by run #306); the last functions deploy was run #310 from `052dd258` (2026-12-04, all 45 incl. multi-page and reviews planner and builder, log read); the last site deploy was `f4c9d1a` (2026-12-04, published 2:58 PM, builds stopped; earlier `eaa62b0` 2026-12-02 and `f6df2c7` 2026-11-24); the last functions deploy was run #293 from `3ce313e` (2026-11-18, all 45 functions); since then **no Edge function entry changed** (only three new, unused `_shared` helper files were added); the site's visible changes since the last deploy are the plans-page wording, the regenerated example sites and one unused library file.

## What this day does, in one paragraph
It turns on, in a safe order, the things that are finished and parked: the logo and background feature (database, builder and portal card), the three audit fixes (Contact page kept in the plan, the real title and share text in the saved page, the two workers nothing woke), and the new plans-page wording. It does NOT turn on Stripe checkout, the AI receptionist or a production scheduler (see "Not in this deploy"). **Credits: the database, the functions and the staging dispatcher cost 0 Netlify credits (they are Supabase and GitHub). Only the site deploy (Phase 5) costs 15.**

## 1. What is waiting (every parked item, and whether it is in this deploy)
"IN" means it goes live on this day if the owner approves. "NOT in this deploy" always says why.
| Piece | What it does | Gated step it needs | In deploy day 2? |
|---|---|---|---|
| Plans-page wording (Option A) and regenerated example sites, `src/lib/productCatalog.ts` | Starter says "Premium one-page website"; Growth no longer says "up to 5 core pages"; example sites use the new template | site deploy (15 credits) | **IN** (Phase 5) |
| `05_ten_run_check_follows_strict_count.sql` | Stops the "ten clean runs" readiness check flickering | migration | **IN, recommended** (tiny and additive; or leave it for the final month, decision D2) |
| `15_site_brand.sql` | Database side of the client's logo and background: roles, owner hide flag, choices, builder read | migration | **IN** |
| `docs/drafts/patches/15_builder_brand.patch` | The builder publishes the logo and background into the client's site | `deploy_functions` | **IN** |
| `docs/drafts/function-patches/build-business-website.static-seo.patch` | The builder writes the real title, description, share tags and headline into the saved page (audit F3) | `deploy_functions` | **IN** |
| `docs/drafts/function-patches/prepare-build-plan.page-order.patch` | The planner keeps Home and Contact when it cuts the page list (audit F2) | `deploy_functions` | **IN** |
| `docs/drafts/patches/15_portal_brand.patch` | The "Your logo and background" card in the client portal, wired into the setup form and the Business changes page | site deploy | **IN** (Phase 5; useless before the migration is applied) |
| `docs/drafts/function-patches/dispatcher-add-missing-lanes.patch` | Wakes the two workers nothing wakes (audit F9): `apply-business-change-request`, `build-business-location-pages` | a workflow file change (gated, its own approval) | **IN** (Phase 4, decision D3) |
| `13_stripe_checkout_links.sql` and `docs/drafts/functions/create-client-checkout-link/` | Hosted Stripe checkout links | migration + function adoption + Stripe test key + webhook secret | **NOT in this deploy:** no Stripe test account or key yet; applying the tables early only adds unused schema |
| `supabase/migrations/306_ai_receptionist.sql` and `docs/drafts/functions/receptionist-call-webhook/` | AI receptionist foundation | migration + function adoption + provider account + keys + lawyer read | **NOT in this deploy:** promoted to migration 306 on 2026-12-11 (owner approved in chat), local proof only, not applied; apply only through the guarded staging run after a read-only validation. Earlier reason: no provider chosen, owner decisions open (`docs/AI_RECEPTIONIST_PLAN.md` section 11) |
| `18_owner_release_failed_job_reservations.sql` | Owner-only release of one failed job's usage reservations (audit F15), so a failed build attempt no longer blocks a Starter client's next attempt | migration (gated) | **NOT in this deploy:** the owner has not decided whether a failed job earns a refund; the draft is owner-triggered only. Promote it when the owner says yes. |
| `supabase/migrations/316_booking_pending_requests_count.sql` | Booking: open requests count toward the "people at the same time" number (so with 2 places a 3rd request for one hour is refused), and the number can go up to 200 | migration (gated; replaces three applied booking functions); no site deploy needed (the card source already says 200 and its server message handles both limits) | **Database part DONE:** APPLIED 2026-12-17 (run #333); no site deploy is needed. Earlier note: promoted from draft 29 on 2026-12-17, local proof only (regression test plus `scripts/control-booking-pending.mjs`, 15 of 15 planted bugs caught; the older 309, 311 and 315 tests updated to the new rule), not applied; needs the read-only dry run and the guarded apply with the owner's Approve click |
| `docs/drafts/migrations/30_booking_staff_list.sql` | Booking staff list, step 1: the owner adds, renames and pauses names; a public read of the active names. No booking rule changes, so visitors see nothing new | draft migration (gated), then site deploy for the owner screen | **NOT in this deploy:** parked draft, local proof only (sidecar test plus 4 of 4 planted bugs caught), screen parked as `docs/drafts/patches/30_booking_staff_card.patch`, not promoted, not applied |
| `docs/drafts/migrations/31_manage_my_booking.sql` | Visitors check or cancel their own request with the code and email they used (no new table) | draft migration (gated), then site deploy for the visitor section | **NOT in this deploy:** parked draft, local proof only (sidecar test plus 8 of 8 planted bugs caught), screen parked as `docs/drafts/patches/31_booking_manage_card.patch`, not promoted, not applied |
| `docs/drafts/migrations/32_booking_pick_a_person.sql` | Staff list step 2: the visitor picks a person (or Anyone) on the public booking page; the person has their own free times | draft migration (gated; needs draft 30 first), then site deploy for the picker | **NOT in this deploy:** parked draft, local proof only (sidecar test plus 10 of 12 planted bugs caught), screen parked as `docs/drafts/patches/32_booking_pick_a_person.patch`, not promoted, not applied |
| `supabase/migrations/307_shop_locations_and_stock.sql` | Shop locations, spots and per-location stock with client-only adjust and count functions and a shopper availability function (no quantities, no private labels) | migration (gated) | **NOT in this deploy:** promoted to migration 307 on 2026-12-11 (owner approved in chat), local proof only, not applied; apply only through the guarded staging run after a read-only validation. Earlier reason: parked; no shop client needs per-location stock yet, a sale does not take stock from a location until a separate gated change to the order path exists, and no portal page calls it. Promote it when the owner says yes. |
| `supabase/migrations/308_booking_confirmed_appointments.sql` | Confirmed booking appointments with a database-level no-double-booking rule, client confirm and cancel functions, and a public busy-times list | migration (gated) | **NOT in this deploy:** promoted to migration 308 on 2026-12-11 (owner approved in chat), local proof only, not applied; apply only through the guarded staging run after a read-only validation. Earlier reason: parked; booking stays approval-first (owner decision D8), no booking client is waiting, and the `btree_gist` extension must first be confirmed on the hosted plan. Separate gated change still needed so a confirmed appointment can show on the request itself. |
| `supabase/migrations/309_booking_public_free_times.sql` | Public list of free start times for a service (read-only; follows the request form's rules and hides confirmed appointments) | migration (gated) | **NOT in this deploy:** promoted to migration 309 on 2026-12-11 (owner approved in chat), local proof only, not applied; apply only through the guarded staging run after a read-only validation. Earlier reason: parked; it depends on draft 21 and is useless until a business can confirm requests (booking stays approval-first, owner decision D8). The request form does not yet refuse a taken time; that is a separate gated change to an applied function. |
| `supabase/migrations/310_shop_places_setup.sql` | A shop adds and edits its own places, spots and low-stock marks (depends on 307) | migration (gated) | **Applied to staging 2026-12-12 (run #322, log read).** Read-back of its three functions and grants is the next step; the page stays hidden until then. |
| `supabase/migrations/311_booking_no_double_booking_finish.sql` | The request form refuses a time a confirmed appointment already blocks, and declining or cancelling a request cancels its appointment (replaces two applied 283 functions) | migration (gated) | **Applied to staging 2026-12-14 (run #324, log read).** Read-back of its two functions and grants is the next step. |
| `supabase/migrations/304_maintenance_off_client_allowance.sql` and `305_uptime_check_default_60_minutes.sql` | 304: site-health checks stop drawing from the client's own monthly allowance (audit F22). 305: uptime checks default to every 60 minutes, existing plans on the old 15-minute default move to 60 | 2 migrations (gated) | **APPLIED 2026-12-07 (run #315, log read; dry run #314 listed exactly 304 and 305).** The scheduled dispatcher (F21) may now be fixed (still gated) |
| `docs/drafts/function-patches/build-business-website.multi-page.patch` | Builder side of the multi-page template (copies only the pages that are on, one title and description per page, v1 stays the default) | function adoption + planner patch + proof build on a disposable client | **IN deploy day 3 (adopted 2026-12-04, owner approved):** applied to the builder and planner source; the patch file is kept only because its offline test and break-it control still read it. NOT live until the guarded function deploy |
| `docs/drafts/function-patches/prepare-build-plan.multi-page.patch` | Planner side of the multi-page template (the approval card lists exactly the pages the site will have; new plans are marked business-v2) | function adoption, applied together with the builder patch | **IN deploy day 3 (adopted 2026-12-04, owner approved):** applied to the builder and planner source; the patch file is kept only because its offline test and break-it control still read it. NOT live until the guarded function deploy |
| `supabase/migrations/303_owner_redesign_rebuild.sql` | Two owner-only database functions: list blocked redesign requests and approve one so a rebuild starts (finding F13; no table or column change) | guarded `apply_migrations` run (owner phrase and Approve click) | **IN deploy day 3 (owner approved 2026-12-04):** promoted from draft 16; NOT applied until the guarded run |
| `src/components/OwnerRedesignRequests.tsx` and the Exception center page | The owner card "Redesign requests waiting for you" (list, confirm, Approve and rebuild) | site deploy, after migration 303 is applied | **IN deploy day 3:** in source; visible only after the site deploy |
| Reviews (client-supplied): `_shared/reviews.mjs`, planner, builder, client brief box, both templates | Customer reviews box in the website brief, carried through the plan to a reviews section on the site (hidden when none) | guarded function deploy (planner, builder) and site deploy (brief box); the templates are read from the safe branch by new builds | **IN deploy day 3 (owner approved 2026-12-04):** in source, tested; NOT live until the deploys |
| `docs/drafts/migrations/17_scheduler_lanes.sql` | Production scheduler, database half (lanes, OFF switch, due-lanes function, kill switch; no cron, no web call) | guarded `apply_migrations` on the production project, only after the extension facts are checked | **NOT in this deploy:** parked; production does not exist yet |
| `supabase/migrations/312_client_products_and_booking_gate.sql` (with the portal wiring in `src/components/QuickLinks.tsx`) | Per-client products (a client can hold several, each with a tier and a status) and the Booking gate: a client without Booking is refused on every owner and public booking path, and pausing Booking closes the public page at once. Existing booking pages keep working (owner-added Booking row, decision G1). The portal hides the Booking card for a client without Booking; before 312 is applied the read fails and the cards stay as today | migration (gated), then site deploy | **APPLIED to staging 2026-12-16 (run #327).** The portal card wiring needs the owner-approved site deploy; **NOT in the next deploy unless the owner says so.** Promoted 2026-12-15 (decision G2). Launch blocker before the first real client (decision G1) |
| `supabase/migrations/313_tier_ladder_fix.sql` | Fixes the tier ladder so every higher plan includes everything in the plan below: Intelligence and Enterprise gain the two Growth features they were missing (basic lead scoring, competitor opportunities). Additive only, no row is removed | migration (gated) | **APPLIED to staging 2026-12-16 (run #327), together with 312; nothing to deploy.** Promoted 2026-12-15 |
| `supabase/migrations/314_members_product_gate.sql` | Membership as its own product, per client (same pattern as Booking in 312): a client without Membership is refused on every owner membership function and the shopper "am I a member" check; clients that already have members keep it. The portal home also hides the Members card for a client without it | migration (gated), then site deploy | **NOT in this deploy:** promoted to migration 314 on 2026-12-16 (owner approved in chat), local proof (regression test plus `scripts/control-members-gate.mjs`, 10 of 10 planted bugs caught); the migration is APPLIED to staging (2026-12-16, run #329), so the site deploy shipped 2026-12-16 (commit `5a40b55d`), so nothing is outstanding for it |
| `supabase/migrations/315_booking_parallel_slots.sql` | Booking: how many people can be booked at the same time (several barbers on shift). One setting per business, default 1; confirming uses the first free place; the free-times list, request form and public busy list follow | migration (gated; replaces four applied booking functions), then the site deploy for the owner card and the Today page | **Database part DONE:** APPLIED 2026-12-17 (run #331); only the site deploy for the owner card and the Today page is open. Earlier note: promoted to migration 315 on 2026-12-16, local proof (regression test plus `scripts/control-booking-parallel.mjs`, 14 of 14 planted bugs caught), not applied; needs the read-only dry run, the guarded apply with the owner's Approve click, then the site deploy |
| `docs/drafts/functions/generate-store-background/` | Picture maker for stores | function adoption + provider key + spending cap | **NOT in this deploy:** needs a provider account and key |
| `01_outreach_inbound_and_unsubscribe.sql`, `02_owner_client_directory_v2.sql`, `03_prelaunch_waitlist.sql`, `04_addon_packs.sql`, `docs/drafts/waitlist/`, `docs/drafts/ui/` | Older drafts (outreach replies, client directory, waitlist, add-on packs, parked screens) | migration and/or screens | **NOT in this deploy:** nothing in the launch path needs them today; each keeps its own row in `docs/drafts/migrations/README.md` |
| Production scheduler (`docs/PRODUCTION_SCHEDULER_PLAN.md`) | What wakes the workers in production | owner decision + migration + secrets | **NOT in this deploy:** a plan only; production does not exist yet |

## 2. Decisions to make first (Option A / B / C each; Claude recommends)
**D1. How much goes in.** A) Everything marked IN, in the order below (recommended). B) A zero-credit day: Phases 1 to 4 only (database, functions, dispatcher), no site deploy; this gives the builder fixes (F2, F3, F9) and the logo and background in the pipeline, but clients cannot yet SEE the upload card, and the plans-page wording waits. C) A site-only day (Phase 5): 15 credits, a small visible change, and the new card would be useless without the migration; not recommended.
**D2. Draft 05.** A) Include it (recommended: one small additive migration that removes a confusing flicker before the final month). B) Leave it for the final month, as `docs/FINAL_MONTH_RUNBOOK.md` already sequences it.
**D3. The two-line dispatcher patch.** A) Approve it now (recommended: it makes structured change requests and Enterprise location pages work on staging). B) Wait and decide it together with the production scheduler.
**D4. The proof client (Phase 6).** A) An existing disposable Business test client whose site already exists (the Starter test client from `docs/TIER_TEST_SHEET.md`), using a redesign request (cheapest). B) A fresh disposable Business test client through setup (the full path; a new site can cost more credits, like a QA run). Never a real client, never the candle client's store.
**D5. Date and time.** Pick about two hours. Read the Netlify credits first and write the number down; the handoff recorded 179.7 of 300 on 2026-11-23 with an expiry of 2026-12-22 (check the dashboard: it lags).

**Owner answers (2026-12-02):** D1 = A (everything marked IN), D2 = A (include draft 05), D3 = A (approve the two-line dispatcher patch; it still needs the guarded apply), D4 = A (existing Starter test client, redesign request). D5 (date, time and the Netlify credit reading) is still open. Nothing has been applied or deployed.

## 3. The order, and why
0. Decisions. 1. Claude prepares everything in source. 2. Database. 3. Functions. 4. Staging dispatcher. 5. Site deploy. 6. Proof with a test client. 7. Smoke test.
Why this order: the database first, because the builder and the portal card call database functions; the builder tolerates the database function being missing (it treats that as "no pictures"), but the card does not. The functions before the site, so by the time a client can see the card, a picture they upload will actually be published. The dispatcher before the proof, because the safety scan and change requests are woken by it. The site last, because it is the only step that costs credits and the only one clients see.

## Phase 1: Claude prepares (source only, no credits, no approvals)
1. `git fetch`; confirm `git rev-parse HEAD` equals `git ls-remote origin refs/heads/safe/checkpoint-autonomy-wave35-sales`. If the clone is shallow, run `git fetch --unshallow origin safe/checkpoint-autonomy-wave35-sales` first (a shallow clone hides the last-deploy commit; the preflight now FAILS instead of saying "nothing changed" when it cannot tell).
2. Promote the drafts to real migrations with the next free numbers, in this order: draft 05 first (301, if D2 = A), then draft 15 (302, or 301 if D2 = B). Move each sidecar test to `scripts/sql/local-full-schema/regression/`, keep the "NOT APPLIED" header, run `node scripts/check-migration-integrity.mjs` and `npm run test:local-full-schema` (must be fully green; the rehearsal on 2026-12-02 gave 69/69 with both drafts promoted, so a different count means something moved: write it down and find out why).
3. Apply the patches in this order, each with `git apply <patch>`, then delete the applied patch file: (a) `docs/drafts/patches/15_builder_brand.patch`, (b) `docs/drafts/function-patches/build-business-website.static-seo.patch`, (c) `docs/drafts/function-patches/prepare-build-plan.page-order.patch`, (d) `docs/drafts/patches/15_portal_brand.patch`. (The test `npm run test:static-seo` proves (a) and (b) apply together in either order.)
4. The tests that read the parked files already accept BOTH states (parked, and adopted once the patch file is gone): `scripts/test-site-brand.mjs`, `scripts/test-site-brand-ui.mjs`, `scripts/test-ai-desk.mjs` (reads the page rule from the planner or from `_shared/page-plan.mjs`) and `scripts/test-site-options.mjs` (accepts the static-SEO form of the builder's loop), plus the two brand controls. Nothing to flip by hand. Still by hand: delete the two `15_*` entries in `scripts/test-parked-patches.mjs`; update `docs/drafts/patches/README.md`, `docs/drafts/function-patches/README.md` and `docs/drafts/migrations/README.md`. After adoption the break-it controls for the brand and static-SEO tests need a fresh look (they were written against the parked patch files). The step-4 claim "no older test needs editing" that this plan made earlier was WRONG: the rehearsal found four tests and one type error (see "Rehearsal" below).
5. Update `scripts/preflight-deploy-day.mjs`: `expectedPendingMigrations` to exactly the promoted files, and after Phase 2 `lastAppliedMigration`. Leave the dispatcher patch for Phase 4 (it is a workflow file and needs its own approval).
6. Find out the real value of the template source branch (see "Known unknowns", item 1) and report it.
7. `npm run test:ci-parity` fully green, then `node scripts/preflight-deploy-day.mjs` (the only allowed failure is a dirty tree before the commit; it must list exactly the pending migrations and say `deploy_functions` IS needed). Push to the safe branch. Report exact files, checks and SHA. The CI notice about "sensitive files" (migrations, functions, `siteBrandConfig.ts`) is expected: it prints a notice, it does not block.

**Rehearsal (2026-12-02, repeatable):** `node scripts/rehearse-deploy-day-phase1.mjs` (add `--quick` to skip the build and database harness, `--keep` to inspect the copy) does all of steps 2 to 5 and the checks of step 7 on a throwaway copy of the repository, changing nothing real and pushing nothing. Its first run found: four tests that pinned the parked text (fixed, they now accept both states), a plan test that demanded the deleted patch files exist (fixed), and a real type error in the builder patch that the Edge function type check would have rejected on the day (fixed in `_shared/site-brand.mjs`). Final run: 14 of 14 steps green, harness 69/69, CI parity 74/74. Re-run it right before the day and after any change to a draft or patch; it must be green.

## Phase 2: the database on staging (owner approvals)
Owner form card for every run (the "Run workflow" page of `manual-supabase-stage.yml`):
| Field | Value |
|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` (never `main`) |
| Choose validation or explicit runtime mutation | step A: `validate_foundation`; step B: `apply_migrations`; step C: `validate_foundation` again |
| Confirmation | step A and C: blank; step B: `APPLY-NXQ-SUPABASE-STAGING` typed by hand, no trailing space (run #292 was refused for exactly that, which is the safety check working) |
A. Read-only `validate_foundation`. Claude reads the "Migration dry run" log: it must list EXACTLY the promoted migrations and nothing else. Anything else: stop and ask.
B. `apply_migrations`. The owner clicks Review deployments, `nxq-staging`, Approve and deploy (never done by Claude). Claude reads the log: one "Applying migration ..." line per migration, no error.
C. `validate_foundation` again: "Remote database is up to date." Then Claude updates the preflight's `lastAppliedMigration` and records the run numbers.

## Phase 3: the functions (owner approvals; 0 Netlify credits)
One run of the same workflow: action `deploy_functions`, confirmation `APPLY-NXQ-SUPABASE-STAGING`, then the owner's Approve click. **This ships ALL 45 functions** (it cannot ship one), so Claude first confirms with `node scripts/preflight-deploy-day.mjs` what changed since run #293. Claude reads the log: the coverage check passes, 45 functions deployed, no error, and `build-business-website` and `prepare-build-plan` are among them. There is no per-function version history in Supabase, so the rollback is a revert commit plus another `deploy_functions` run (see "If something looks wrong").

## Phase 4: the staging dispatcher (a workflow file: its own approval)
1. Owner approves the two-line change in chat. Claude applies `docs/drafts/function-patches/dispatcher-add-missing-lanes.patch`, runs `npm run test:ci-parity` (the lane guard now reports no known gap; flip its list as the test instructs), pushes.
2. Owner runs the "NXQ Staging Worker Dispatcher" manually (Run workflow, from the safe branch). Claude reads the log: `Waking apply-business-change-request` and `Waking build-business-location-pages` appear and answer without an error. (The scheduled 5-minute run is known to fail on `main`; the manual run is the reliable one until the production scheduler exists.)
3. If a lane answers 401, 404 or 5xx: stop and report it; do not edit secrets in chat.

## Phase 5: the site deploy (15 credits; skip it on a zero-credit day, D1 = B)
Follow `docs/ONE_SITE_DEPLOY_RUNBOOK.md`: (1) the owner turns Netlify builds ON; (2) Claude pushes ONE trigger commit; (3) the owner publishes the green deploy; (4) the owner turns builds OFF and says "builds stopped". Claude records the credits before and after and adds the result to the runbook's deploy log. What appears: the new plans-page wording, the new example sites, and (because the migration is already applied) the "Your logo and background" card in the setup form and the Business changes page.

## Phase 6: proof with a disposable Business test client (this is the real test)
A QA run cannot prove this: QA-only clients are refused a logo and background by design. Use the client chosen in D4. Never a real client.
1. As the test client, open the setup form or Business changes (the card is the same in both) and upload a logo (a see-through PNG), a background picture, and tick "show my name". Expected: each shows "Being checked for safety", then, after the safety scan lane runs, "Ready. It shows on your website the next time your site is updated."
2. Queue the site update the normal way for that client (for the existing test client: a redesign request approved by the owner; for a fresh test client: the normal setup approval). **How the owner queues a rebuild for an existing client is not verified in the repo: Claude reads `docs/NEXT_LOCAL_CLIENT_PLAYBOOK.md` and the owner pages in Phase 1 and writes the exact clicks into this plan before the day.**
3. When the build finishes, Claude reads the build's step output (the owner screen or the run record): the `generate_website_draft` step shows `brand_pictures` = 2 (and nothing in `brand_skipped`), and the `run_quality_checks` step shows `static_seo.applied` with 9 parts and nothing in `static_seo.skipped` (if a part is skipped, a template placeholder moved: report it, do not guess).
4. Open the PREVIEW site (the preview is not production and costs no Netlify production credits): (a) view-source shows the client's real title, description and share tags, no placeholder words; (b) the logo is in the header and in the big panel, readable on both a dark and a light logo; (c) the background shows, softened, with every line of text still easy to read; (d) the same checks at phone width; (e) turning "show my name" off hides the name next to the logo.
5. Optional, only if the owner wants it: hide the logo with the owner function and rebuild, to prove a hidden picture disappears and its file is removed from the site (the function exists; no owner screen does yet; Claude supplies the exact statement for the owner to run, which is a gated step).
6. Change request check (audit F9): as the test client, send a low-risk structured change (for example a new phone number). Expected: it moves from "queued" to applied within a few dispatcher runs.
7. Planner check (audit F2, optional): a new test client with a trade business type and five or more services on Starter shows Contact in the page list on the owner's approval card.
8. Credits read and written down. **Only after step 4 passes** does Claude add "your logo and background" to the public plan wording (the promise-audit rule: nothing is promised until it is live), as a separate commit for the next site deploy.

## Phase 7: smoke test (Claude checks with the owner, about 10 minutes)
- [ ] The plans page: Starter reads "Premium one-page website: services, about, photos and contact"; Growth has no "up to 5 core pages" line.
- [ ] The five example sites open (`/examples/...`): a real letter in the header mark, the business's own services in the two hero cards, no overlap on a phone.
- [ ] A client portal opens the setup form and the Business changes page with no red error; the brand card shows its five background choices; "Show my business name" saves.
- [ ] The setup brief's "A photo background" hint now points at the logo and background box.
- [ ] The owner pages still load (`/owner`, `/owner/client-lifecycle`, `/owner/store-look`); the candle client's store still loads, new logo sharp.
- [ ] `/store/<her-slug>` add to cart reaches checkout (do not pay).
- [ ] Netlify builds are OFF; credits written in the deploy log.

## If something looks wrong
Do not rebuild (credits). Tell Claude exactly what you see (screenshot). Rollbacks, by piece:
| Piece | Rollback |
|---|---|
| Site | Netlify Deploys: publish the previous deploy (`eaa62b0` from 2026-12-02, or the one before) |
| Functions | A revert commit of the function patches, then another `deploy_functions` run (same phrase and approval). The builder treats a missing brand function as "no pictures", so a half-state is safe |
| Database (05, 15) | Both are additive. Draft 15 can be neutralised without dropping data by taking the card away (site rollback) and leaving the tables; the builder then simply has nothing to read. A destructive undo is a separate, gated decision |
| Dispatcher | Revert the two-line commit; the scheduled run is unchanged otherwise |
| A client's site looks wrong after a rebuild | The owner hides the logo or background (the function exists), and rebuilds; or the client removes the picture in the card |

## Stop conditions (stop and ask, never push through)
The dry run lists anything other than the promoted migrations; a log shows an error or a refusal; the functions run's coverage check fails; `static_seo.skipped` is not empty; a picture appears on a site before its safety scan said clean and released; credits read lower than 15 before Phase 5.

## Known unknowns (Claude resolves these in Phase 1, or the owner confirms them)
1. **Which branch the builder reads the template from.** The builder reads `templates/business-v1` from the branch named in the function secret `NXQ_AUTOMATION_SOURCE_REF` (default `main`). The value is not in the repo. `main` (stale since 2026-08-13) has no `templates/business-v1` at all, so staging must point at the safe branch, otherwise no build since October could have worked. **Consequence: the template changes already pushed (logo and background support, the saved-page changes to `app.js`, the visitor-facing sentence) apply to the NEXT build on staging the moment they are pushed, with no deploy in between.** They are additive and were tested against older pages, but this coupling is the finding: before real clients, pin that setting to a reviewed tag so a push cannot change a client's new build.
2. How an existing client's site is rebuilt (Phase 6 step 2).
3. Whether anything outside the repo (a Supabase dashboard schedule) already wakes the two missing workers.
4. The exact Netlify credits (the dashboard lags; read it right before and right after).

## After deploy day, separately (each gated)
1. Pin the template source setting to a reviewed tag (known unknown 1) as part of the production hardening.
2. The owner screen for hiding a client's logo or background (a parked screen to build), and a notice to the owner when a client uploads a background (open owner question).
3. Stripe test mode: the Stripe account, test key and webhook secret entered by the owner; then draft 13, the checkout function and the webhook patch (`docs/drafts/functions/create-client-checkout-link/README.md`).
4. The AI receptionist: the owner's decisions, the lawyer read, a provider, then draft 14 (`docs/AI_RECEPTIONIST_PLAN.md`).
5. The production scheduler and the production Supabase project with backups (`docs/PRODUCTION_SCHEDULER_PLAN.md`, `docs/REAL_LAUNCH_GATE.md`).
6. Key rotation, the final-month scanner proof and evidence refresh, then the owner's sign-off (`docs/FINAL_MONTH_RUNBOOK.md`, `docs/KEY_ROTATION_PLAN.md`).
7. The remaining audit items: the premium template (reviews section, more industry looks), tier differences, and proving the monthly report on a live site (`docs/TIER_PROMISE_AUDIT_2026-12.md`).

---

# Deploy day 1 plan (written 2026-11-24): DONE, kept for the record

**STATUS 2026-11-24 (owner said "everything", "she uploads", "today"):** Phase 1 is DONE: drafts 06, 08, 10 and 11 are now migrations 296, 297, 298 and 299 (NOT applied); patches 08, 10, 11 and 12 are APPLIED in the source (not deployed); the phone logo layout is built; CI parity 74/74, store tests 86/86, local database harness 62/62 (including the four regression tests); `node scripts/preflight-deploy-day.mjs` passes except the clean-tree check before the commit, expects pending migrations to be exactly 296 + 297 + 298 + 299, and reports that no Edge function changed (so `deploy_functions` is NOT needed). Phase 2 step A is DONE (run #296, `validate_foundation`, dry run listed exactly 296 + 297 + 298 + 299, log read). Step B is DONE (run #298 applied 296 to 299; log read: four "Applying migration" lines, no error; staging is now through 299). Step C is DONE (run #300, owner-started, log read: "Remote database is up to date."; the stuck duplicate #299 was cancelled). PHASE 2 IS COMPLETE. NEXT: Phase 3, the one 15-credit main-app deploy. UPDATE 2026-11-24 (later): migration 300 (manual launch mode) was also applied (run #302) and verified (run #303), so staging is through 300.

Goal: put everything that is built and waiting onto staging and the site in ONE clean day: the database changes, the screens, the candle client's new logo and background. Builds stay OFF until step 4. One main-app deploy costs 15 Netlify credits (about 180 left on 2026-11-23).

## What is waiting (all finished and tested; the migrations are in the repo as 296 to 299 but NOT applied, the screens are in the source but NOT deployed)
| Piece | What it does | Gated step it needs |
|---|---|---|
| Draft 06 | Two internal tables become owner-only reads (no client-visible change) | migration |
| Draft 08 + patch 08 | Shipping fee: flat fee, free-over, pickup (store page and the owner's Shipping fee card) | migration + screens |
| Draft 10 + patch 10 | A client's own logo and background (database check, upload card on the Live store page); owner colour saves keep their pictures | migration + screens |
| Draft 11 + patches 11 and 12 | Automatic background maker server side, owner limits and approval page (`/owner/backgrounds`), client "Make me a background" button. Switched OFF and zero by default, so nothing happens until the owner sets numbers | migration + screens |
| Candle client logo v2 | `public/brand/light-of-the-world-logo-v2.webp` (already in the repo) | ships with the deploy, then one owner setting |
| Phone logo layout | Decided 2026-11-24 (Option A): on phones the logo sits inside the hero above the title instead of as a fixed background behind the glass cards | BUILT and browser-checked 2026-11-24 (8 of 8); ships with the deploy |
| Edge function `generate-store-background` | The picture maker | NOT part of deploy day; a later, separate gated step (see the end) |

## Decisions to make first (Option A / B / C each; Claude recommends)
1. **How much goes in.** A) everything above in one day (recommended: each piece passed its own tests, 66/66 database harness). B) a smaller "look" deploy: draft 10 + patch 10 + logo only. C) later.
2. **The candle client's background.** A) she uploads it herself with the new card after the deploy (recommended: it tests the real client flow). B) Claude drafts a one-off owner SQL statement to set it by hand (gated, needs your approval).
3. **Date.** Pick a day you have about two hours and credits of at least 15.

## Phase 1: Claude prepares (source only, no credits, no approvals)
1. `git fetch`, confirm the branch tip against `origin`, `npm run test:ci-parity` green.
2. (Phone logo layout: DONE 2026-11-24.) Re-run the parked patch guard; refresh patch 08 if the page changed under it (routine in `docs/drafts/patches/README.md`).
3. Promote the drafts to real migrations with the next free numbers, in dependency order (06, 08, 10, then 11; draft 10 must come before draft 11): move each sidecar test to `scripts/sql/local-full-schema/regression/`, keep the "NOT APPLIED" header, run `node scripts/check-migration-integrity.mjs` and `npm run test:local-full-schema`.
4. Apply patches 08, 10, 11, 12; flip the three "nothing in the app uses these rules yet" tests (listed in the patches README); delete the applied patches and their entries in `scripts/test-parked-patches.mjs`.
5. `npm run test:ci-parity` must be fully green, then `node scripts/preflight-deploy-day.mjs` (the only allowed failure is a dirty tree before the trigger commit). Push to the safe branch. Report exact files, checks and SHA.

## Phase 2: the database on staging (owner approvals; Claude may start each run only for an action approved in chat)
Owner form card for every run (the "Run workflow" page of `manual-supabase-stage.yml`):
| Field | Value |
|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` (never `main`) |
| Choose validation or explicit runtime mutation | step A: `validate_foundation`; step B: `apply_migrations`; step C: `validate_foundation` again |
| Confirmation | step A and C: blank; step B: `APPLY-NXQ-SUPABASE-STAGING` typed by hand (no trailing space) |
A. Read-only `validate_foundation`. Claude reads the "Migration dry run" log: it must list EXACTLY the approved migrations (and nothing else). Anything else: stop and ask.
B. `apply_migrations`. Owner clicks Review deployments, `nxq-staging`, Approve and deploy (never done by Claude). Claude reads the log: one "Applying migration ..." line per migration, no error.
C. `validate_foundation` again: "Remote database is up to date".

## Phase 3: the main-app deploy (15 credits)
Follow `docs/ONE_SITE_DEPLOY_RUNBOOK.md`: (1) owner turns Netlify builds ON; (2) Claude pushes ONE trigger commit; (3) owner publishes the green deploy; (4) owner turns builds OFF and tells Claude "builds stopped". Claude records the credits before and after.

## Phase 4: the candle client's look (no build, no credits)
1. `/owner/store-look`: set her logo to `/brand/light-of-the-world-logo-v2.webp` and save (colours and her uploaded pictures are kept).
2. Her background: per decision 2 above.
3. Keep her old logo file as the rollback (set the logo path back and save).

## Phase 5: smoke test (Claude checks with the owner, about 10 minutes)
- [ ] Her store loads on a computer and a phone: new logo sharp, no text colliding, glass cards readable.
- [ ] `/owner/backgrounds` loads; the maker is OFF; limits show zeros. The client card "Make me a background" is NOT shown (it appears only after the owner switches the maker on).
- [ ] A test client's Live store page: the "Logo and background" card appears; a small picture asks for the "may look soft" tick; the rights tick is required; saving shows the picture on that store.
- [ ] Owner `/owner/store-look` colour save does not remove an uploaded picture.
- [ ] If draft 08 is in: the owner's Shipping fee card saves; a test order shows the fee; pickup works.
- [ ] Add to cart and reach checkout (do not pay). `/owner/client-lifecycle` loads.
- [ ] Netlify builds OFF; credits read and written in the deploy log.

## If something looks wrong
Do not rebuild (credits). Tell Claude exactly what you see (screenshot). Rollbacks: front end, Netlify Deploys, publish the previous deploy; the maker, leave the switch OFF (default); look, set the logo path back; the migrations are additive (draft 06 only narrows who can read two internal tables; it can be restored by recreating the old policies).

## After deploy day, separately (each gated)
1. The Edge function: draft folder `docs/drafts/functions/generate-store-background/` (see its README): adopt into `supabase/functions` with a manifest entry and a `verify_jwt = false` line, a scheduler entry, a provider account with a spending cap, its key stored as a server secret (never in chat), the provider's CURRENT docs read and one live test, then the guarded function deploy.
2. The manual-mode change for the three key-dependent readiness checks (not drafted yet).
3. Key rotation (`docs/KEY_ROTATION_PLAN.md`), the final-month scanner proof and evidence refresh, then the owner's sign-off.

## Phase 7 result (2026-12-03, owner clicks on staging)
- PASSED: plans page; examples page and the Northline Plumbing example (letter mark, services in the two hero cards); `/owner`, `/owner/client-lifecycle`, `/owner/store-look`, `/owner/commerce` and the Commerce clients list all load without a red error; the client portal shows the brand card in the Redesign panel and its upload, safety scan and "Ready" flow works.
- NOT TESTABLE on staging: the candle store's public page says "This storefront is not open yet". The page asks for a Stripe-ready store and Stripe is not connected on staging (parked, gated), so this is expected and not a regression. Checking her logo and add-to-cart needs the production site, and the logo v2 setting on `/owner/store-look` is still an open owner step.
- KNOWN, NOT A NEW FAULT: the live example pages still show the dead "Call now" and "Send an email" buttons (finding F11). The fix is in the repo but the live site is older; it ships with the next site deploy (builds are OFF).
- NOT YET CHECKED: the setup brief's "A photo background" hint and the brand card inside the setup form (the Business changes copy was checked).



## Deploy day 3 result (2026-12-04)
Migration 303 applied (run #309; validated by run #311 "Remote database is up to date"). All 45 functions deployed (run #310 from `052dd258`, coverage passed). Site build `f4c9d1ac`: 27-second build, 130 files, no redirect or header errors, published by the owner at 2:58 PM, builds stopped at 3:01 PM; Netlify then showed 117 credits (lagging). Verified from outside on the live site by fetching the published code: the reviews box in the brief, the owner redesign card and its list function, the F12 button fix, and the reviews code in the example sites. NOT yet proven by a real run: the multi-page build, the reviews section on a built site, the owner card with a real blocked request, and the logo and background build (see the two proof checklists).

## Addendum 2026-12-14: booking screens
The owner booking screens (confirmed appointments, decline frees the time, public free times) are in source with the switches on and are NOT yet in any phase above. They ride along with the Phase 5 site deploy if the owner says so. After that deploy, run `docs/BOOKING_STAGING_TEST_SHEET.md`. D5 (date, time, Netlify credit reading) is still open.

**D5 partly answered 2026-12-14 (owner):** deploy day happens before 2026-12-22 (the recorded Netlify credit expiry). The exact date and two-hour slot are still open; the credit number must be read from the dashboard on the day.

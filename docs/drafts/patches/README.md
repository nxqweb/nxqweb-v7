# Parked front-end patches (NOT applied)

A patch here is finished, tested screen work that calls database functions which only exist in a draft migration.
The CI rule "every source RPC call has a captured migration definition" (correctly) refuses such calls in `src/`,
so the screens wait here until the owner approves promoting the draft.

| Patch | Needs draft | What it adds |
|---|---|---|
| `16_owner_redesign_card.patch` | `16_owner_redesign_rebuild.sql` | Owner card on `/owner/exceptions`: "Redesign requests waiting for you" with an Approve and rebuild button (finding F13). New file `src/components/OwnerRedesignRequests.tsx` plus two lines in `OwnerExceptionCenter.tsx`. Guarded by `test:parked-patches` (+ `scripts/control-parked-patches.mjs`) |
| `30_booking_staff_card.patch` | `317_booking_staff_list.sql` (promoted; apply it first) | Owner card "Your people" on the booking screen (add, rename, pause names): new `src/lib/bookingStaff.ts`, new `src/components/BookingStaffList.tsx`, plus small edits to `bookingGateway.ts`, `bookingSupabaseGateway.ts` and `ClientBooking.tsx`. The pure rules (`src/lib/bookingStaffRules.ts`, test `scripts/test-booking-staff-rules.mjs`) are already in `src/`. Guarded by `test:parked-patches` |
| `31_booking_manage_card.patch` | `318_manage_my_booking.sql` (promoted; apply it first) | Visitor section "Check or cancel your request" at the bottom of `/book/<slug>` (code plus email): new `src/lib/bookingManage.ts`, new `src/components/BookingManage.tsx`, small edits to `bookingGateway.ts`, `bookingSupabaseGateway.ts`, `PublicBooking.tsx`. Pure rules (`src/lib/bookingManageRules.ts`, test `scripts/test-booking-manage-rules.mjs`) are already in `src/`. Guarded by `test:parked-patches` |
| `32_booking_pick_a_person.patch` | `319_booking_pick_a_person.sql` (promoted; apply it first) | Visitor picks a person on `/book/<slug>` (an "Anyone" default, free times and the request follow the person): new `src/lib/bookingPeople.ts`, edits to `bookingFree.ts`, `bookingGateway.ts`, `bookingSupabaseGateway.ts`, `PublicBooking.tsx`. Pure rules (`src/lib/bookingPeopleRules.ts`, test `scripts/test-booking-people-rules.mjs`) are already in `src/`. Cut on top of patches 30 and 31 |
| `39_report_customer_value.patch` | `39_report_customer_value.sql` | Reports page: the box "What is one job or customer usually worth to you?" plus the labeled estimate line (new `src/components/ReportCustomerValue.tsx`, edits to `ClientBusinessReports.tsx` and `report-value.css`). The pure rules (`src/lib/reportValue.ts`, `test:report-value`) are already in `src/`. Look check: `ESTIMATE=1 node scripts/manual/reports-e2e.mjs`. Guarded by `test:parked-patches` |
| `43_review_asks.patch` | `43_review_asks_after_bookings.sql` | Reviews page: turns on "Who to ask" (new `src/lib/reviewAsksGateway.ts`, the switch in `reviewAsksConfig.ts`). The screen and rules are already in `src/`. After applying, flip "the switch is off" in `scripts/test-review-asks.mjs` |
| `44_business_facts.patch` | `44_business_facts.sql` | Turns on `/client/google` (new `src/lib/businessFactsGateway.ts`, the switch, a quick link card) and lets the website builder use the confirmed phone, area, address and hours. Needs a functions deploy for the builder half. After applying, flip the two "off" checks in `scripts/test-google-page.mjs` |
| `45_google_connection.patch` | `45_google_business_connection.sql` plus the deployed `google-business` function and Google's approval | Shows the "Connect Google" card (new `src/lib/googleProfileGateway.ts`, the switch). Steps in `docs/drafts/functions/google-business/README.md` |
| `46_booking_page_look.patch` | `46_booking_page_look.sql` | Turns on a client's own look for `/book/<slug>` and the "Look of your page" card on the booking screen: new `src/lib/bookingLookGateway.ts` and two lines in `bookingSupabaseGateway.ts`. The screens and rules (`BookingFrame.tsx`, `BookingLookCard.tsx`, `bookingLook.ts`, test `scripts/test-booking-look.mjs`) are already in `src/`, unseen until then. Guarded by `test:parked-patches` |

To apply after the draft is promoted to a real migration: `git apply docs/drafts/patches/<name>.patch`, then `npm run test:ci-parity`.
If the patch no longer applies because the files changed, re-make the same edits by hand; the patch is the reference.

A patch goes stale whenever the pages it touches change. `scripts/test-parked-patches.mjs` fails as soon as that happens (and every patch must be listed in it). To refresh: commit your work, run `git apply --3way docs/drafts/patches/<name>.patch`, fix any conflict, run the store tests (two shipping checks fail on purpose while the screens are wired), write the new diff of the parked files over the patch, then take the screens out again with `git apply -R`.

Patch 09 (late payment button) was applied on 2026-11-18 when draft 09 became migration 295, and deleted.

Patch 10 note: after applying it, three older tests that say "nothing in the app uses these rules yet" become false on purpose and must be flipped to "the card uses them": `scripts/test-logo-rules.mjs` (last-but-one check), `scripts/test-background-upload-and-generator.mjs` and `scripts/test-background-generation.mjs` (the "nothing in the app uses these" checks, for `backgroundRules`). Patches 08 and 10 both edit `src/pages/ClientCommerceLiveStore.tsx` in different places; they were checked to apply together (08 first, then 10).

Patch 11 note: patches 08, 10 and 11 were checked to apply together and to compile and lint together (2026-11-24). Patch 11 edits `src/App.tsx` and `src/pages/OwnerPortal.tsx` (two one-line additions each) and adds `src/pages/OwnerBackgrounds.tsx`.

Patch 12 note: its import line sits at the END of `src/pages/ClientCommerceLiveStore.tsx` on purpose, so it never shares lines with patches 08 and 10, which edit the same page. Patches 08, 10, 11 and 12 were checked to apply together in three different orders and to compile and lint together (2026-11-24).

Patches 08, 10, 11 and 12 were APPLIED on 2026-11-24 (drafts 06, 08, 10 and 11 became migrations 296 to 299 on the owner's go) and deleted. Nothing is parked right now; the folder is kept for the next one.

Patches 15_builder_brand and 15_portal_brand (2026-12-02): both wait for draft 15. Each was applied to a clean tree and re-checked (lint, type-check, production build, and for the portal patch the real-browser test) and then reversed. The portal patch needs no edits to older tests: the logo and background rules are imported only by `src/lib/siteBrand.ts` (named in `scripts/test-logo-rules.mjs` and `scripts/test-background-upload-and-generator.mjs`). After applying them, flip the `scripts/test-site-brand*.mjs` "still a draft" checks and delete the two entries in `scripts/test-parked-patches.mjs`.

**Adopted 2026-12-02 (owner chose deploy day 2, options D1 to D4 = A):** patches 15_builder_brand and 15_portal_brand were applied to the source and their files removed. They are NOT live until the guarded function deploy and the site deploy.

**Adopted 2026-12-04:** `16_owner_redesign_card.patch` was applied (card component plus Exception center line) together with migration 303 (promoted from draft 16); the patch file was removed. NOT live until migration 303 is applied and the site is deployed. Nothing is parked in this folder.

**Parked 2026-12-15:** `25_portal_products.patch` waits for draft `25_client_products_and_booking_gate.sql`. It makes the portal home hide the Booking card when the database clearly says the client does not have Booking (`list_my_products`); any error or a database without the function keeps today's cards. The pure reader it uses, `src/lib/myProducts.ts`, is already in the source and tested by `scripts/test-my-products.mjs`. The booking screen's own "not part of your plan" message needs no patch: it reads a field the current database simply does not send yet.

**Adopted 2026-12-15:** `25_portal_products.patch` was applied to `src/components/QuickLinks.tsx` together with migration 312 (promoted from draft 25); the patch file and its entry in `scripts/test-parked-patches.mjs` were removed, and `scripts/test-my-products.mjs` now checks the real component. NOT live until migration 312 is applied and the site is deployed (before that, the read fails and the portal keeps today's cards). Nothing is parked in this folder.

**Applied 2026-12-16:** the Members portal patch was applied to `src/components/QuickLinks.tsx` together with the promotion of draft 27 to migration 314, and the patch file was deleted.

**Applied 2026-12-16:** the booking "People at the same time" card (`28_booking_parallel_slots_card.patch`) was applied together with the promotion of draft 28 to migration 315, and the patch file was deleted.

**Apply the parked screen patches in number order** (30, then 31, then 32), each only after its own draft is a real, applied migration (31 and 32 were cut on top of the ones before them; the guard test checks them in that order). Patch 32 also needs draft 30 (it reads the public people list).

Checked 2026-12-17: patches 30, 31 and 32 applied together in number order compile, lint and pass every store test (`scripts/test-booking.mjs` was loosened so it passes with or without them). No test edits are needed when applying them.

**Applied 2026-12-21 (owner chose Option A in the project chat):** patches 30, 31 and 32 were applied to `src/` in number order (migrations 317 to 319 are live on staging). The patch files were MOVED to `docs/drafts/patches/applied/` instead of deleted (file deletion needs an owner-approved list); `scripts/test-parked-patches.mjs` still reads them there as the reference for what the screens may do, and now also checks the live wiring. The "Your people" card wording was updated because visitors can now pick a person. NOT live until the next owner-approved site deploy. Nothing is parked in this folder.

**Parked 2026-12-21:** `35_setup_draft_server_save.patch` waits for draft `35_setup_draft_and_plan_lock.sql` (promote to migration 321 only with the owner's yes). It saves the setup sheet to the client's account as they type and restores it on any device (the newer copy wins; typing that already started is never overwritten; the copy is cleared after sending). The pure pieces it uses (`pickNewerDraft`, the device save time, `applyDraft` in `ClientPortal.tsx`) are already in `src/` and tested by `scripts/test-website-brief.mjs`. Guarded by `test:parked-patches`.

**Applied 2026-12-21:** `35_setup_draft_server_save.patch` was applied to `src/` together with the promotion of draft 35 to migration 321 (owner's yes on the decision card); the file moved to `docs/drafts/patches/applied/` (kept, not deleted). NOT live until migration 321 is applied and the site is deployed (before that, the account read fails quietly and the sheet keeps using the device copy). Nothing is parked in this folder.

**Applied 2026-12-22:** `40_shield_counts.patch` was applied to `src/` together with the promotion of draft 40 to migration 326 (owner's yes on the decision card); the file moved to `docs/drafts/patches/applied/` (kept, not deleted). NOT live until the next owner-approved site deploy; if the read is missing or fails the tab falls back to what the portal could always read.

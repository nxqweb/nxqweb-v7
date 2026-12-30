# Draft migrations (NOT real migrations)

SQL here is **not** in `supabase/migrations/`, so it is never picked up by the migration integrity check,
the guarded workflows, or any apply step. `scripts/test-local-full-schema.mjs` applies each draft (sorted
by file name) to its disposable local database AFTER all real migrations, then runs the sidecar
`<name>.test.sql`, which must end by selecting `DRAFT_TEST_OK`.

Moving a draft into `supabase/migrations/` (with its final number) and applying it is a stop-and-ask
gate: it needs the owner's explicit approval and the guarded staging workflow.

| Draft | Purpose | Plan |
|---|---|---|
| `01_outreach_inbound_and_unsubscribe.sql` | Opt-out and inbound-reply service functions plus an index | `docs/OUTREACH_MIGRATION_PLAN.md` section 3 |
| `02_owner_client_directory_v2.sql` | Owner client directory v2 with `client_code` and `nxq_id`, searchable (additive) | `docs/CLIENT_ID_AND_NXQ_ACCOUNT_PLAN.md` |
| `03_prelaunch_waitlist.sql` | Pre-launch waitlist: emails only, service-role write path, erase on removal, owner invites people in waves (added 2026-11-04) | `docs/WAITLIST_AND_EXAMPLE_PAGE_PLAN.md`, `docs/LAUNCH_PLAN_JUNE16.md` |
| `04_addon_packs.sql` | Add-on packs: catalog (seeded pack INACTIVE), per-client row, append-only events, one owner-only switch; billing stays manual (added 2026-11-04) | `docs/BUSINESS_SUITE_PLAN.md` |
| `13_stripe_checkout_links.sql` | Attempts table and five service-role-only functions for hosted Stripe checkout links (billing model A1); amount from the database, QA-only and already-subscribed clients refused (added 2026-11-26; NOT applied; local harness 67/67 with two control runs) | `docs/drafts/functions/create-client-checkout-link/README.md` |
| `16_owner_redesign_rebuild.sql` | Owner-only functions to list blocked redesign requests and approve one so the existing scheduled lane starts a rebuild (finding F13; no table change; DB-tested end to end including the real bootstrap; added 2026-12-03, NOT applied) | `docs/NEXT_LOCAL_CLIENT_PLAYBOOK.md` section 2b |
| `18_owner_release_failed_job_reservations.sql` | Owner-only function that releases the still-reserved usage rows of ONE failed job and audits it (finding F15; no table change; DB-tested locally 2026-12-06, 74/74 full-schema checks; the test also fails when the function is broken two ways) | handoff finding F15 |
| `39_report_customer_value.sql` | Customer value for the monthly report (2026-12-21, owner chose Option A): one small table (`client_report_settings`, row security on, no direct grants) and two own-client functions to read and save "what is one job or customer usually worth", 1 to 100,000 US dollars. The Reports page uses it for a labeled estimate; nothing stored changes. NOT applied. Local harness passes. Its screen is `docs/drafts/patches/39_report_customer_value.patch` | handoff, "monthly value report" |
| `43_review_asks_after_bookings.sql` | "Who to ask" for a review (2026-12-22): customers whose confirmed appointment ended in the last 30 days, with ready words the client sends from their own phone or mail app. One small table (outcomes and one-way contact fingerprints only) and two own-client functions. Nobody can be left out for being unhappy (Google's review rules). NOT applied. Sidecar test passes. Screen: `docs/drafts/patches/43_review_asks.patch` | handoff, "Google on autopilot" |
| `44_business_facts.sql` | One place for a client's business details (2026-12-22): name, phone, website, description, address or service area, opening hours. One table and two own-client functions. No Google account or approval needed. NOT applied. Sidecar test passes. Screen and builder: `docs/drafts/patches/44_business_facts.patch` | handoff, "Google on autopilot" |
| `45_google_business_connection.sql` | A client's own Google Business Profile connection (2026-12-22): profile, sign-in and log tables plus seven service-role-only functions; the sign-in token lives in Vault. Needs 44 first, the draft function `google-business`, and Google's approval of our project. NOT applied. Sidecar test passes | handoff, "Google on autopilot" |
| `46_booking_page_look.sql` | A client's own look for their public booking page (2026-12-22): one empty column on `booking_workspaces` and three functions to read, save and publicly show a look made only of known choices plus one small logo. No existing function or rule changes. NOT applied. Its screens are in `src/`, unseen until `docs/drafts/patches/46_booking_page_look.patch` connects them | handoff, "every page in the client's own look" |
| `60_receptionist_tab.sql` | The Receptionist tab (2026-12-25): per-business limit on live calls, loop and spam stops, call search and "done", private notes, own calendar whose blocked time closes booking times, private calendar link (only a fingerprint stored), summary for up to 31 days, call words deleted after 30 to 90 days. Added 2026-12-27: what the assistant does, opening hours with a time zone, subjects it stays away from, and the steps the client sets it up with; without a booking page a wish goes onto the client's own calendar. Replaces four functions of 306 and `nxq_booking_peak_load` of 316 with the same names and rights. NOT applied. Sidecar test passes, and the tests of 306, 316 and 319 pass on top of it | handoff, "Receptionist tab" |
| `84_connected_calendars.sql` | The calendar a client already uses (2026-12-27): connections, sign-ins on their way, and server-only functions that keep busy times fresh. Links and sign-ins lie in Vault, only busy times are stored, disconnecting removes them. Needs 60 first. NOT applied. Sidecar test passes | `docs/drafts/functions/calendar-connect/README.md` |
| `86_first_payment_by_itself.sql` | The first card payment through a plan's Stripe link switches the plan on without a hand step (2026-12-27): a secret pay code per client, a server-only function that checks code, price and client before it connects the Stripe customer, one item for the owner when something does not fit, sales tax stored next to a card payment, late payment messages still count the money. Replaces four functions from 176, 336 and 338. NOT applied. Sidecar test: `86_first_payment_by_itself.test.sql`; webhook test: `npm run test:plan-checkout` |
| `88_fast_with_many_clients.sql` | Fast with many clients (2026-12-28, found with a load test on made-up data): 78 row rules ask "who is this?" once per question instead of once per row, and lists that grow with every client get an index. The rules allow and refuse exactly the same. NOT applied, no yes yet. Sidecar test passes. | Head of the file |
| `89_big_stores_open_at_once.sql` | Big stores open at once (2026-12-28): orders in steps of 50 with search and views, and the few numbers the start pages show, as three new own-store functions plus three rows on the staff list. The pages use them when they are there and the older functions until then, so the order of publish and migration does not matter. NOT applied, no yes yet. Sidecar test passes. | Head of the file, `src/lib/orderPages.ts` |
| `90_managers_per_location.sql` | Managers per location (2026-12-28): a person on the team can work at certain locations and then sees and changes only the orders, customer requests, appointments and leads of those; new work goes to a location by hand, by a rule, by the booked person or by the location page a message came from. NEEDS draft 89 first. Nothing changes for anybody until somebody picks a location. NOT applied, no yes yet. Sidecar test passes, every planted fault was caught. | Head of the file, `docs/STAFF_LOGINS.md` |
| `91_clear_old_counters.sql` | Clears the per-visitor counters of migration 204 every hour once they are two days old (2026-12-29): the clean-up existed, but no timer called it. One timer, no table or function change. NOT applied. Sidecar test included | `docs/drafts/functions/check-any-website/README.md` |
| `92_web_link.sql` | Terium Web Link, first part (2026-12-29): one shared page for every company on the same job. Companies, people, invitations, materials, work, deadlines, private notes, late messages, signing for deliveries, questions and changes between two companies, a fix list, a daily log, the first planned day of deliveries and dates, asking for a plan and the owner's answer (no price is stored), a job that keeps its plan as it is once it is done, and a record of every change, reachable only through functions that decide what each company may see. Off after applying; no existing table, function or rule is changed. NOT applied. Sidecar test included | `docs/WEB_LINK.md` |
| `93_watchdog_before_first_call.sql` | The watchdog over calls from the database to the server functions fails every two minutes in a database where no call was made yet, so on a brand-new live copy (2026-12-30). One line added to the function of migration 210. NOT applied. Sidecar test included | none |
| `94_one_store_job_never_stops_the_rest.sql` | "Process next job" on the owner's store page took the oldest waiting store; when that one had no website project yet or its plan check said no, the press failed and every store behind it waited (2026-12-30). Now it is put back with the reason and the next one gets its turn. Stores open on /shop without it, so nothing is on fire. NOT applied. Sidecar test included |
| `95_contact_email_follows_login.sql` | A client who changes their login email kept getting our notices at the old address (2026-12-30). Now the address on the client's row follows, when it was the old login address. One trigger on the login table, like the one that makes a client at sign-up. No order, no switch. NOT applied. Sidecar test included |
| `54_ai_allowance_per_plan.sql` | AI allowance per plan (2026-12-25): two empty amounts per plan that only the owner fills in, counted from the client's own payment day, a hard stop, bought credit for anything past it, and two service-role functions every AI feature uses (`nxq_ai_hold` before a call, `nxq_ai_settle` after it, in millionths of a dollar, with an optional share per feature). NOT applied. Sidecar test passes | handoff, "AI designer" |
| `64_delete_my_data.sql` | "Delete my data" that really deletes (2026-12-25). The client confirms with a password or code, has 30 days to change their mind, then a worker removes their files, every row and their login. What they paid stays seven years for tax law, without contact details. A client who still pays is never deleted. OFF after applying: the owner switches it on, and picks if and when clients who cancelled are deleted, at `/owner/security`. Deploy `process-data-subject-request` and `dispatch-notifications` of the same commit first. NOT applied. Sidecar test passes (fills every table for two made-up clients, deletes one, finds nothing of them anywhere and the other untouched) | Works without it: a request reaches the team, the owner card stays hidden |
| `63_two_step_login.sql` | Two-step login, enforced by the database (2026-12-25): whoever set up an authenticator app must have used it in this session. A check in front of every data request, plus the same rule on stored files, the owner list and the client list. Nobody without a second step is affected. Apply AFTER the site publish that has the code screen. NOT applied. Sidecar test passes | `supabase/functions/_shared/two-step.ts`, `/owner/security` |
| `65_backup_timer_and_safety_notices.sql` | The timer for the nightly backup, a notice when no backup worked for 26 hours, and a notice when a live website is down or changed without an update from us (2026-12-25). No table changes. Works before or after the backup settings exist. The emails need the `dispatch-notifications` deploy and the owner's email switch. NOT applied. Sidecar test passes | `docs/BACKUP_AND_RESTORE.md` |
| `56_site_assistant_ai.sql` | AI answers for the "Ask a question" button (2026-12-25): the client's own switch (starts off), what the AI must not talk about, counts per day without any words, and server-only functions that hand out one business's public facts. After draft 54. NOT applied. Sidecar test passes | `docs/drafts/functions/site-assistant-ai/README.md` |
| `62_site_designs.sql` | Where the AI designer keeps each client's words, ideas, pick and drawn home page (the kept one and a new one), a short lock so two open tabs cannot ask the AI at once, and the marks of all other clients' designs (used to keep two sites from looking alike). Server only: row security without a policy. NOT applied. Sidecar test passes | handoff, "AI designer" |
| `58_store_design_in_look.sql` | A store's look can name its own page design (2026-12-25). Adds one allowed value, `design: "bubbles"`, to the look rules; `owner_set_store_look` keeps a saved design when only colors or the logo change; and writes the design for the one shop whose shipped logo turns it on today, so uploading its own logo later does not lose it. The shop itself can never set a design. The pages work without it. ON HOLD since 2026-12-26: that shop went back to the normal page, so remove the last step (it writes the design for the shop) before any use. NOT applied. Sidecar test passes | handoff, "glass bubble store" |


Note: drafts 14, 20, 21 and 22 were promoted to real migrations 306, 307, 308 and 309 on 2026-12-11 (owner approved in chat; local proof only, NOT applied to Supabase; the receptionist webhook function stays a draft in `docs/drafts/functions/`).

Note: the pgcrypto search_path repair was promoted from a draft to real migration 257 on 2026-10-05

Note: draft 19 was promoted to real migration 304 on 2026-12-07 (owner chose Option A in chat), together with new migration 305 (uptime default 60 minutes). Both are promoted and NOT applied; apply 304 BEFORE any fix to the scheduled dispatcher (F21).
(approved by the owner; not yet applied to staging). Its regression test lives in
`scripts/sql/local-full-schema/regression/`. Draft numbering for the rest is assigned on approval (258+).

Drafts 04, 05 and 06 were promoted on 2026-10-06 (owner approved) to real migrations `258_nxqx_display_names`, `259_client_lead_sources` and `260_monthly_report_covers_previous_month`; their tests now live in `scripts/sql/local-full-schema/regression/`. The remaining drafts (01-03) apply after all real migrations and pass their sidecar tests in `npm run test:local-full-schema` (needs a local PostgreSQL; run as root with `NXQ_LOCAL_PG_OS_USER=postgres`). Nothing here is applied to staging or production.

Draft 04 (`owner_link_stripe_customer` and friends) was promoted on 2026-10-06 (owner approved) to real migration `261_owner_link_stripe_customer`; its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 05 (revoke the `anon` role's privileges on 7 core tables) was promoted on 2026-10-06 (owner approved) to real migration `262_revoke_anon_table_grants`; its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 03 (Scanii counts for the database launch-readiness check) was promoted on 2026-10-06 (owner approved) to real migration `263_malware_provider_scanii_readiness`; its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 05 (hide `data_subject_requests.last_error` from clients) was promoted on 2026-10-06 (owner approved, after the front-end change was published) to real migration `264_hide_data_request_internal_errors`; its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 03 (QA-only clients pass `client_feature_access`) was promoted on 2026-10-07 (owner approved) to real migration `265_qa_clients_pass_feature_access`; its test now lives in `scripts/sql/local-full-schema/regression/`. Only drafts 01 and 02 remain.


The claim-skip draft (`03_claim_next_job_skips_guard_denied`) was promoted on 2026-10-08 (owner approved) to real migration `266_claim_next_job_skips_guard_denied`; its test now lives in `scripts/sql/local-full-schema/regression/`. Only drafts 01 and 02 remain.

The top-pages draft (`03_rollup_top_pages`) was promoted on 2026-10-09 (owner approved) to real migration `267_rollup_top_pages`; its test now lives in `scripts/sql/local-full-schema/regression/`. Only drafts 01 and 02 remain.

The shopper-accounts draft (`04_shopper_accounts`) was promoted on 2026-10-15 (owner approved in chat) to real migration `268_shopper_accounts`; its test now lives in `scripts/sql/local-full-schema/regression/`. Only the journey-wording draft (03) remains here.

The store-profile draft (`05_store_profile`) was promoted on 2026-10-16 (owner approved in chat) to real migration `269_store_profile`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT yet applied to staging (apply needs the owner's separate explicit approval and the guarded workflow).

The order-by-email draft (`05_store_order_by_email`) was promoted on 2026-10-16 (owner approved in chat) to real migration `270_store_order_by_email`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT applied to staging. Only the journey-wording draft (03) and drafts 01 and 02 remain here.

The menu-mode draft (`06_store_menu_mode`) was promoted on 2026-10-16 (owner said "promote 06" in chat) to real migration `271_store_menu_mode`; its test now lives in `scripts/sql/local-full-schema/regression/` and the 270 test was updated for the new unknown-mode wording. NOT applied to staging. Only drafts 01, 02 and 03 (journey wording) remain here.

The referral-invoice-credit draft (`07_referral_invoice_credit`) was promoted on 2026-10-17 (owner said "promote 07 and wire it") to real migration `272_referral_invoice_credit`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT applied to staging. Only drafts 01, 02 and 03 (journey wording) remain here.

The reviews draft (`05_reviews_collector`) was promoted on 2026-10-17 (owner said "promote reviews" in chat) to real migration `273_reviews_collector`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT yet applied to staging. Its page is wired at `/client/reviews` (portal link "Get reviews"). NOTE: `supabase db push` applies ALL pending migrations in order, so applying 273 also applies 272 (referral credit, dormant by design). Only draft 06 (Booking) remains here besides 01-04.


The two security drafts from the 2026-10-17 scan (`09_fix_duplicate_variant_oversell`, `10_revoke_client_direct_table_writes`) were promoted on 2026-10-18 (owner chose "A") to real migrations `274_fix_duplicate_variant_oversell` and `275_revoke_client_direct_table_writes`; their tests now live in `scripts/sql/local-full-schema/regression/`. NOT yet applied to staging; they go with 272 + 273 on deploy day.

Draft 10 (website photos at setup) was promoted on 2026-10-18 (owner said "lets do all of that") to real migration `276_site_photos`; its test lives in `scripts/sql/local-full-schema/regression/`. NOT applied yet: see `docs/PHOTO_BACKEND_RUNBOOK.md`.

Draft 09 (AI Desk build plans) was promoted on 2026-10-18 (owner chose "A") to real migration `277_ai_desk_build_plans`; its test lives in `scripts/sql/local-full-schema/regression/`. NOT applied yet: see `docs/AI_DESK_KIT.md` and `docs/OCT22_DEPLOY_DAY_CHECKLIST.md`.

Note: `11_site_assistant.sql` was promoted to real migration 278 (`supabase/migrations/278_site_assistant.sql`) on 2026-10-26 with the owner's approval; it is in the repo but NOT applied (`docs/SITE_ASSISTANT_PLAN.md`, "Promotion progress").

The QA-maintenance cost pool draft (`05_qa_maintenance_off_the_cost_pool`) was promoted on 2026-11-04 (owner chose option C in chat) to real migration `287_qa_maintenance_off_the_cost_pool`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging on 2026-11-04 (run #282; the owner typed the phrase and approved; the read-only dry run #281 listed exactly 287).

Drafts 05, 07 and 08 from the 2026-11-13 review were promoted on 2026-11-13 (owner chose Option A in chat) to real migrations `288_tighten_two_read_and_insert_policies`, `289_untracked_stock_is_orderable` and `290_referral_credit_lock`; their tests now live in `scripts/sql/local-full-schema/regression/`. NOT applied to staging. For 290, a real two-session race was run by hand on the local database on 2026-11-13: the old function recorded 80.00 of credit (40 + 40) when 45 existed, the new one 45.00 (40 + 5). Draft 06 (a product decision) stays a draft.

Draft `09_server_enforces_order_mode.sql` (2026-11-13): known bug "order mode is not enforced by the server". The existing guard trigger on `commerce_orders` now refuses public direct-payment orders when the store's order mode is email or menu (both entry points, the plain and the Stripe-ready function). Online stores and stores with no mode set are unchanged. Test fails against the old function (control). Not promoted, not applied.

Draft `10_direct_order_idempotency.sql` (2026-11-13): known bug "orders have no idempotency key" on the direct-payment path. The key rides inside the customer details (no signature change, older pages keep working); a repeated key returns the first order (same number and total) and creates nothing; the same key with another email, and malformed keys, are refused; a unique index is the last backstop. Real simultaneous double-submit run by hand on the local database: the old function made 2 orders and reserved 4 stock, the new one 1 order and 2 stock. The test also covers the Stripe-ready wrapper and fails against the old function (control). The store page change is already in the repo (`newCheckoutKey` in `src/lib/storeCatalog.ts`, used by `PublicCommerceStorefront.tsx`, with checks in `scripts/test-store-catalog.mjs` and `scripts/test-store-experience.mjs`): until the draft is promoted and applied the extra key is simply ignored by the database. Not promoted, not applied.

Drafts 09 and 10 (server enforces the order mode; idempotency key on direct-payment orders) were promoted on 2026-11-13 (owner chose "promote 09 and 10" in chat) to real migrations `291_server_enforces_order_mode` and `292_direct_order_idempotency`; their tests now live in `scripts/sql/local-full-schema/regression/`. NOT applied to staging. Draft 06 (a product decision) is the only draft left here besides 01 to 03.


Drafts 07 and 09 were promoted on 2026-11-18 (owner chose "07 and 09 now" in chat) to real migrations `294_new_order_owner_notification` and `295_confirm_late_direct_payment`; their tests now live in `scripts/sql/local-full-schema/regression/`. Draft 09's screens (the Orders page button) were applied from their parked patch at the same time. Neither migration is applied to staging yet.

Drafts 06, 08, 10 and 11 were promoted on 2026-11-24 (owner chose "everything" for deploy day) to real migrations `296_owner_only_internal_policy_reads`, `297_store_shipping_fee`, `298_store_media` and `299_store_background_generation`; their tests now live in `scripts/sql/local-full-schema/regression/`. 299 needs 298 applied first. Nothing is applied to staging yet. Drafts 01 to 04 remain.

Draft 05 (manual launch mode) was promoted on 2026-11-24 (owner: "promote and apply 05") to real migration `300_manual_launch_mode`; its test now lives in `scripts/sql/local-full-schema/regression/`. Nothing is applied until the guarded run. Drafts 01 to 04 remain.

**Promoted 2026-12-02 (owner chose deploy day 2, D1 and D2 = A):** draft 05 became `301_ten_run_check_follows_strict_count.sql` and draft 15 became `302_site_brand.sql`. NOT applied to staging until the guarded `apply_migrations` run.

**Draft 17 (2026-12-04, owner chose scheduler option B):** `17_scheduler_lanes.sql` plus its sidecar test. The database half of the production scheduler: a lane table (the same 16 lanes the staging dispatcher wakes), a switch that is OFF by default, a status-only call log, `nxq_scheduler_due_lanes()` (which lanes have work) and an owner kill switch. It has NO cron entry, no web call and no secret; those are separate gated steps that need the provider's current documentation checked first (see `docs/PRODUCTION_SCHEDULER_PLAN.md`). Tested in the local full-schema run (73/73); `npm run test:scheduler-lanes-db-control` breaks 11 rules one at a time and demands the draft's test goes red. Not applied.

**Promoted 2026-12-04 (owner approved deploy day 3):** draft 16 became `303_owner_redesign_rebuild.sql`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT applied until the guarded `apply_migrations` run. Draft 17 (scheduler lanes) stays parked.

Note: draft 23 was promoted to real migration 310 on 2026-12-12 (owner approved in chat; local proof only, NOT applied to Supabase).

Note: draft 24 was promoted to real migration 311 on 2026-12-12 (owner approved in chat; local proof only, NOT applied to Supabase).

**Draft 25 (2026-12-15, overnight, decision G1):** `25_client_products_and_booking_gate.sql` plus its sidecar test. Adds `client_products` (one row per client per product, with a tier and a status; deny-by-default), mirrors the main plan into it, gives the owner add/pause/cancel functions, and gates Booking in the two helpers every booking function already uses (`nxq_my_booking_workspace`, `nxq_booking_client_ok`). Clients that already have a booking page get an owner-added Booking row so nothing they set up disappears. Control run: `node scripts/control-client-products.mjs` (local Postgres). **Promoted to migration 312 on 2026-12-15** (owner picked Option A, decision G2, and approved the promotion in chat); the file now lives in `supabase/migrations/`, its test in `scripts/sql/local-full-schema/regression/`, and the control is `scripts/control-client-products.mjs`.

**Draft 26 (2026-12-15, overnight):** `26_tier_ladder_fix.sql` plus its sidecar test. Growth has basic lead scoring and competitor opportunities but Intelligence and Enterprise did not, so a client who upgraded would lose two features. The draft adds those rows for the two higher plans (additive, `on conflict` sets enabled). The test checks the whole ladder generically (every higher Business plan includes every lower plan's features), that Starter gained nothing, and the exact row count. The full table is pinned by the full-schema harness (`scripts/sql/local-full-schema/tier-matrix.json`) and explained in `docs/TIER_MATRIX.md` (`node scripts/tier-matrix.mjs`). **Promoted to migration 313 on 2026-12-15** (owner approved in chat); test moved to `scripts/sql/local-full-schema/regression/313_tier_ladder_fix.test.sql`.

**Draft 27 (2026-12-15) was PROMOTED on 2026-12-16 to `supabase/migrations/314_members_product_gate.sql`** (owner approved in chat; local proof only, not applied). Its test is `scripts/sql/local-full-schema/regression/314_members_product_gate.test.sql`, its control is `scripts/control-members-gate.mjs` (10 of 10 caught), and the older membership regression test (284) now gives its test clients the Membership product.

**Draft 28 (2026-12-16) was PROMOTED the same day to `supabase/migrations/315_booking_parallel_slots.sql`** (owner approved in chat; local proof only, not applied). Its test is `scripts/sql/local-full-schema/regression/315_booking_parallel_slots.test.sql`, its control is `scripts/control-booking-parallel.mjs` (14 of 14 caught). Design: `docs/BOOKING_PARALLEL_SLOTS_DESIGN.md`.

Note: draft 29 (open booking requests count toward the same-time number; cap raised to 200) was promoted to real migration 316 on 2026-12-17 (owner approved in chat; local proof only, NOT applied).





**Draft 30 (2026-12-17) was PROMOTED the same day to `supabase/migrations/317_booking_staff_list.sql`** (owner approved in chat; local proof only, not applied). Its test is `scripts/sql/local-full-schema/regression/317_booking_staff_list.test.sql`. Draft 32 (pick a person) needs it.


**Draft 31 (2026-12-17) was PROMOTED the same day to `supabase/migrations/318_manage_my_booking.sql`** (owner approved in chat; local proof only, not applied). Its test is `scripts/sql/local-full-schema/regression/318_manage_my_booking.test.sql`.


**Draft 32 (2026-12-17) was PROMOTED the same day to `supabase/migrations/319_booking_pick_a_person.sql`** (owner approved in chat; local proof only, not applied). Its test is `scripts/sql/local-full-schema/regression/319_booking_pick_a_person.test.sql`.

| `33_booking_person_hours.sql` | Per-person working hours: owner sets a weekly list per person (empty = business hours); a person with hours is offered only inside them AND inside the business hours; replaces two functions from 319, adds one server-only helper and two owner functions; needs 317 and 319 applied (added 2026-12-17, NOT applied, local harness 91/91, 11 of 12 planted bugs caught, the other is an equivalent seatbelt). Known edge: saving EMPTY business hours does not switch the page off while a person still has hours of their own (the page then simply offers no times); fix when this is promoted | `docs/PRODUCT_SCENARIOS_AND_ROADMAP_2026-12.md` J4 |
| `34_ops_history_retention_and_index.sql` | Cuts database disk reads (decision D1, owner chose Option A on 2026-12-21). (1) A partial index on `automation_audit_log (created_at desc, id desc)` for the four event types the every-2-minutes dispatch watchdog reads, so its newest-first LIMIT 1 query reads a few pages instead of the whole table (watchdog function unchanged). (2) `nxq_prune_ops_history()`, run daily by pg_cron job `nxq-ops-history-retention` (10:23 UTC), deletes at most 50000 rows per table per run, older than 30 days, and only rows nothing reads: nine noisy machine event types in `automation_audit_log` (never owner-written rows, never the newest row of a type), completed uptime checks of QA-only clients (never alert-linked, never a project's newest 8), `healthy` provider health events (never a connection's newest healthy row), and QA platform cost reservations from earlier calendar months. Owner-only (no API role can run it); each run leaves one summary audit row. Lock note: the index is built inside the migration transaction, so writes to `automation_audit_log` wait while it builds (about 700k rows on staging: expect a few seconds; reads continue). Space is reused inside the tables, files do not shrink. Real clients' maintenance history is NOT pruned (separate product decision). Added 2026-12-21; 15 of 15 planted bugs caught. **PROMOTED the same day to `supabase/migrations/320_ops_history_retention_and_index.sql`** (owner approved Option A in chat; local proof only, not applied); test moved to `scripts/sql/local-full-schema/regression/320_ops_history_retention_and_index.test.sql` | decision D1 (owner chat) |
| `37_quiet_dispatchers_and_denied_claims.sql` | Disk IO step 2 (owner chose Option A on 2026-12-21). (1) A job the paid-capability guard refuses no longer makes its worker retry every minute forever: both shared Edge/AI claims (the v1 claim the classifier, privacy and SEO workers use, and the v2 claim from 266) skip it, keep it queued with attempts untouched, write a plain reason in `last_error` and back it off 15, 30, 60, 120, 240 minutes, then every 6 hours; it still runs by itself once the plan, billing or monthly limit allows, the owner exception center lists it ("Waiting on the client's plan or billing") and "Retry safely" accepts it. No hardcoded job: the job stuck today is handled on the first worker call after apply. (2) Three due checks now match what their worker can claim (privacy no longer counts jobs with no attempts left; classifier and domain skip paused clients), via the new `dispatch_privacy_request_processor()`. (3) Same job names, quieter timers: maintenance and domain dispatch every 5 minutes (one minute after their 5-minute queue jobs), SEO and privacy every 5 minutes, the three staging-only readiness evaluators hourly; website, build plan, production, infrastructure, classifier and notifications stay every minute. No table, column or index change; nothing deleted. Added 2026-12-21; NOT promoted, NOT applied; 18 of 18 planted bugs caught **PROMOTED 2026-12-21 to `supabase/migrations/322_quiet_dispatchers_and_denied_claims.sql`** (owner chose Option A in chat; local proof only, not applied); test moved to `scripts/sql/local-full-schema/regression/322_quiet_dispatchers_and_denied_claims.test.sql`. | Disk IO decision (owner chat, Option A) |

Draft 35 (setup sheet saved on the server + plan lock on the setup submit) was promoted on 2026-12-21 (owner chose Option A on the decision card) to real migration `321_setup_draft_and_plan_lock`; its test now lives in `scripts/sql/local-full-schema/regression/`. NOT applied until the guarded run.

Draft 36 (bot protection for the public forms) was promoted on 2026-12-21 (owner chose Option A on the decision card) to real migration `323_public_form_visitor_limits` and APPLIED to staging the same day (run #348); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 41 (store categories on the public store page) was promoted on 2026-12-21 (owner chose Option A on the decision card) to real migration `324_store_categories_on_storefront` and APPLIED to staging the same day (run #350); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 42 (card payments into each client's own Stripe) was promoted on 2026-12-21 (owner chose Option A on the decision card) to real migration `325_store_card_payments` and APPLIED to staging 2026-12-22 (UTC) (run #352); its test now lives in `scripts/sql/local-full-schema/regression/`. Its functions are in `supabase/functions/store-card-*` since 2026-12-22 (UTC), switched off; setup guide: `docs/drafts/functions/store-card-payments/README.md`.

Draft 40 (the Shield tab's numbers) was promoted on 2026-12-22 (owner chose Option A on the decision card) to real migration `326_shield_overview` and APPLIED to staging the same day (run #355); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 47 (the monthly cap for the smart sorter of "talk to add products") was promoted on 2026-12-22 (owner chose Option A on the decision card) to real migration `327_talk_sort_monthly_cap` and APPLIED to staging the same day (run #359); its test now lives in `scripts/sql/local-full-schema/regression/`. Used by `docs/drafts/functions/sort-spoken-products/`.

Draft 48 (store card payments, safety round) was promoted on 2026-12-23 (owner said yes in chat) to real migration `328_store_card_safety` and APPLIED to staging the same day (run #362); its test now lives in `scripts/sql/local-full-schema/regression/`. The matching store card functions are deployed to staging since run #371 (2026-12-24 UTC).

Draft 49 (setup gaps, a way back after cancelling, honest pipeline numbers) was promoted on 2026-12-24 (owner said yes in chat) to real migration `329_setup_gaps_and_owner_numbers` and APPLIED to staging the same day (run #364); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 50 (booking alerts and the picked person) was promoted on 2026-12-24 (owner said yes in chat) to real migration `330_booking_alerts_and_person` and APPLIED to staging the same day (run #366); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 51 (store subcategories) was promoted on 2026-12-24 (owner said yes in chat) to real migration `331_store_subcategories` and APPLIED to staging the same day (run #368); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 52 (first payment into the payment records) was promoted on 2026-12-25 (UTC, owner said yes in chat) to real migration `333_owner_record_first_payment`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #373.

Draft 38 (company name in one place, now Terium) was promoted on 2026-12-24 (owner said yes in chat) to real migration `332_brand_name_in_one_place` and APPLIED to staging the same day (run #370); its test now lives in `scripts/sql/local-full-schema/regression/`.

Draft 59 (every upload passes the safety check first) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `334_photo_safety_gate`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #375.

Draft 53 (client domains connect without an approval card) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `335_client_domains_automatic`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #378.

Draft 55 (payment links, receipts and notices) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `336_client_basics`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 68 (a plan change reaches the website) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `337_plan_change_reaches_the_website`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 69 (payment dates and reminders) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `338_payment_dates`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 70 (website changes that wait get an answer) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `339_change_requests_get_an_answer`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 71 (messages for a ready report and a cancelled plan) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `340_report_and_cancel_notices`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 72 (emails to booking customers) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `341_booking_customer_emails`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 73 (the client looks before the first website goes online, off) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `342_look_before_online`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #380.

Draft 57 (the company's own website on watch) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `343_house_site`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 66 (website, store and booking in any mix) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `344_parts_of_one_site`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 67 (the search check follows the plan) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `345_search_check_per_plan`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 74 (the terms agreed at sign-up) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `346_signup_terms`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 75 (words for service, town and location pages) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `347_page_words`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 76 (staff logins with roles, off) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `348_staff_logins`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 78 (the Rewards page opened in two tabs) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `349_rewards_two_tabs`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 77 (stores past 500 products) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `350_bigger_stores`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #382.

Draft 81 (changing a product customers can see) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `351_edit_a_live_product`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #384.

Draft 80 (service comes back after paying again) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `352_service_comes_back`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #386.

Draft 79 (automatic messages in plain words) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `353_plain_messages`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #388.

Draft 82 (finishing every order) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `354_finish_every_order`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #390.

Draft 83 (moving an appointment, came or did not come) was promoted on 2026-12-26 (UTC, owner said yes in chat) to real migration `355_after_the_booking`; its test now lives in `scripts/sql/local-full-schema/regression/`. APPLIED to staging 2026-12-26 (UTC), run #392.

Draft 85 (two owner saves that left out their WHERE) was promoted on 2026-12-27 (UTC, owner said yes in chat) to real migration `356_owner_saves_name_their_row`; its test now lives in `scripts/sql/local-full-schema/regression/`. Applied to staging 2026-12-27 (UTC), run #395, read back.

Draft 87 (a timer for the two workers that had none) was promoted on 2026-12-27 (UTC, owner said yes in chat) to real migration `357_wake_the_waiting_workers`; its test now lives in `scripts/sql/local-full-schema/regression/`. Applied to staging 2026-12-27 (UTC), run #398, read back.

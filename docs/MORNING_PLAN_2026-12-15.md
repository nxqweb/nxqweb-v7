# Morning plan (written overnight, 2026-12-15)

Start here. Nothing in this file needs a deploy, a migration or a secret to READ. Where it asks you to do something, it says what and how long it takes.

## What the second overnight run did (all local, tested, pushed; nothing applied or deployed)
- **Rename in one command:** `brand.json` plus `node scripts/rename-brand.mjs` (dry run first, then `--apply`). Rehearsed on a throwaway copy with a made-up name and the full CI checks. Runbook: `docs/BRAND_RENAME_RUNBOOK.md`. On rename day you tell me the new name; the stored database wording needs one small migration (gated, like 258).
- **Tier to tier, locked down:** `docs/TIER_MATRIX.md` shows what every plan includes, where the code checks it, and the gaps. The table is pinned by the local database test and a CI test fails if the code, the builder or the doc drifts from it.
- **Tier ladder fix drafted:** draft 26 (Intelligence and Enterprise were missing two Growth features; nothing uses them yet, so no client is affected today).
- **Booking per client drafted:** draft 25 (a client without Booking is refused everywhere; test clients keep theirs). The portal card hides Booking for those clients (parked patch, applied with the draft).
- **Receptionist reads the client's website:** it now answers from the site's own content (services, hours, booking rules, about text); prices are never read out. Draft function code only, behind the existing switch.
- **Polish and fixes:** page titles, a not-found page, the hero cue on small phones, clearer booking messages, journey links limited to the app, and 8 checks that were quietly red are green again. CI now runs 64 test scripts it was skipping, and a new test fails if a test is ever left out again.
- Details per finding: `docs/WORKFLOW_AND_TIER_FIT_AUDIT_2026-12-15.md` section 8.

## Where things stand
- Staging database: migrations through 311 applied and read back.
- Functions: all 45 deployed on 2026-12-14 (run #325, log read).
- Site: deploy `c6e83db5` published 2026-12-14 4:00 PM, builds OFF ("builds stopped" confirmed in your screenshots).
- Branch `safe/checkpoint-autonomy-wave35-sales`, CI parity 74 of 74 at every push.
- Booking is live on staging for TEST clients only (decision G1). The admin account shows "settings could not be loaded" on `/client/booking` by design; use a client account.
- Timing: Supabase's maintenance window is 15 Dec 2026, 06:15 to 07:15 (the time zone is as the dashboard shows it). No workflow runs or applies in that hour.

## Step 1: finish the booking test (about 15 minutes)
Signed in as the starter test client: `/client/booking`, press Set up booking, add one service and weekday hours, press Open my page, then follow `docs/BOOKING_STAGING_TEST_SHEET.md`. Steps 3, 4, 5 and 6 decide if booking is ready. Send me what you see.

## Step 2: three read-only SQL checks (about 5 minutes; they change nothing)
Paste each into the Supabase SQL Editor and send me the result. They answer the open "check the database" items of the fit audit.

```sql
select pf.slug as family, pft.tier_key, pft.monthly_price, pft.public_status
from public.product_families pf
join public.product_family_tiers pft on pft.product_family_id = pf.id
order by pf.sort_order, pft.sort_order;
```

```sql
select product_family_slug, count(*) as rows, count(*) filter (where enabled) as enabled_rows
from public.nxq_tier_entitlements group by 1 order by 1;
```

```sql
select pf.slug as family, pft.tier_key, count(*) as clients
from public.clients c
left join public.product_families pf on pf.id = c.product_family_id
left join public.product_family_tiers pft on pft.id = c.product_tier_id
group by 1, 2 order by 1, 2;
```

## Step 3: decisions (each is a real fork; answer A, B or C)
1. **ANSWERED 2026-12-15: A** (decision G2); draft 25 promoted to migration 312 (not applied). **Gating model** (`docs/PRODUCT_GATING_DESIGN.md`, Decision 1): A add-on rows per client (my pick; draft 25 is already written this way and proven locally), B extra feature rows in the business family, C a separate project per product. A means: promote draft 25 as the next migration number, dry run, your phrase and Approve.
2. **ANSWERED 2026-12-15: A**, draft 26 promoted to migration 313 (not applied). **Tier ladder fix** (draft 26): A promote it with the next migration (my pick; additive, two features for the two top plans), B leave it until lead scoring is built.
3. **DONE 2026-12-15 (owner: "do all those decisions", took my pick A).** **Monthly report on Starter** (audit T3): A Starter keeps it, and the plans page says so (my pick: the table already allows it, so nothing changes for anyone), B switch it off for Starter (a migration), C leave the page as is (gives more than promised).
4. **ANSWERED earlier in chat (2026-12-14):** each product is its own subscription at the same per-product basis (amounts stay in chat, not here). Only one piece is still open: does any website tier come with Booking included, or is it always separate (my default: always separate)? Original question: **Two products for one business**: how is the second one priced, and is any website tier supposed to include booking?
5. **Wording batch** (audit A3, B1, B2): A one small local change so the Booking and Commerce card wording and the Enterprise vs Web Pro overlap say what exists, plus one migration later for the stored tier text (my pick); B only the screen wording now; C leave it until the gating work.
6. **Detour list** (`docs/DETOUR_LIST_2026-12.md`): backgrounds and logos for new clients, options A, B, C there (my pick A). Not started.

The earlier polish batch (titles, not-found page, missing-store heading, booking message) and the Menu wording are done.

## What I will do the moment you answer (all local, tested, then pushed)
Gating draft and tests (after decision 1), the wording and polish batches (after 3 and 4), with the usual checks before every push. Gated steps (migration apply, deploy, any account or key) still wait for your explicit yes and your Approve click.

## What is blocked on the spending hold (decision A1: nothing opens before about July 2027)
Live Stripe, the AI key, the voice account, the email provider, a production database with backups, the lawyer review. The March 2027 re-check of test-mode accounts stays on the timeline (`docs/LAUNCH_PLAN_JUNE16.md`).

## Where the full findings are
`docs/WORKFLOW_AND_TIER_FIT_AUDIT_2026-12-15.md`: product by product table, tier ladder, workflow joins, the page crawl, and a suggested order. The launch checklist lives at the top of `docs/NXQ_RUNTIME_HANDOFF.md` (no row moved overnight).

## Update after the owner's reply (2026-12-15, daytime)
Done on your say-so, all local and tested:
- **Plans page:** Starter now says it gets a monthly website health report (it really does: the worker is on for every plan). Enterprise and Web Pro each say how they differ (Enterprise = multi-location companies and teams; Web Pro = one local business, hands-on).
- **Owner screen "Products per client"** at `/owner/client-products` (link in the owner menu): add, pause or cancel Booking or any product for one client. It works once migration 312 is applied and the site is deployed.
- **Members gated per client** as draft 27, proven with 10 planted bugs; PROMOTED 2026-12-16 to migration 314 and APPLIED to staging the same day (run #329); the portal card needs the site deploy.
- **Membership product plan:** `docs/MEMBERSHIP_PRODUCT_PLAN.md` (your commerce link, wallet and tap ideas, with honest notes; per-member fee amounts stay in chat).
- **Legal pre-lawyer brief:** `docs/LEGAL_PREP_BRIEF_2026-12.md` (US first, then other regions; not legal advice; a lawyer still decides).
- **Launch checklist** now lists migrations 288 to 313.

Still needs YOU (each is a real choice; reply A, B or C):
1. **Install 312 and 313 on staging?** A: yes, start the read-only dry run (my pick). B: wait until the booking test is finished.
2. **Membership first release** (`docs/MEMBERSHIP_PRODUCT_PLAN.md` section 6): A gate plus QR pass plus shop link (my pick); B gate only; C wallet first.
3. **DONE 2026-12-16: draft 27 promoted as migration 314** (local proof only; the dry run and apply are still the owner's yes).
4. **Logos and backgrounds** (`docs/DETOUR_LIST_2026-12.md`): A hand-made backgrounds for the first clients plus a code-made text wordmark when a client has no logo (my pick, no outside account needed); B build the automatic generator sooner (needs a provider account and spending cap, so not before the hold ends); C also generate logos (not recommended: trademark risk).
5. **Wording leftovers** (audit A3, B2): A use the card words visitors read as the truth and make the stored status and the database tier text match (one local change, then one gated migration later; my pick); B leave it.
6. **Before you buy anything with the new company name:** run the trademark search on the NEW name first (`docs/LEGAL_PREP_BRIEF_2026-12.md`, section 2).

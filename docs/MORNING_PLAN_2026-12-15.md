# Morning plan (written overnight, 2026-12-15)

Start here. Nothing in this file needs a deploy, a migration or a secret to READ. Where it asks you to do something, it says what and how long it takes.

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
1. **Gating model** (`docs/PRODUCT_GATING_DESIGN.md`, Decision 1): A add-on rows per client (my pick), B extra feature rows in the business family, C a separate project per product.
2. **Two products for one business** (answer in chat, not in the repo): how is the second one priced, and is any website tier supposed to include booking?
3. **Wording batch** (audit A2, A3, B1, B2): (A, my pick) one small local change to make the Menu card, the Booking and Commerce card wording, the Enterprise vs Web Pro overlap and the stored tier text all say what exists, then one migration later for the stored text; (B) only the screen wording now; (C) leave it until the gating work.
4. **Polish batch** (audit C1, C2, C3, D1): (A, my pick) per-page titles, a plain not-found page, a heading on the missing-store page and a clearer "this account has no business workspace" message, all local and tested; (B) skip; (C) only the clearer message.
5. **Detour list** (`docs/DETOUR_LIST_2026-12.md`): backgrounds and logos for new clients, options A, B, C there (my pick A). Not started.

## What I will do the moment you answer (all local, tested, then pushed)
Gating draft and tests (after decision 1), the wording and polish batches (after 3 and 4), with the usual checks before every push. Gated steps (migration apply, deploy, any account or key) still wait for your explicit yes and your Approve click.

## What is blocked on the spending hold (decision A1: nothing opens before about July 2027)
Live Stripe, the AI key, the voice account, the email provider, a production database with backups, the lawyer review. The March 2027 re-check of test-mode accounts stays on the timeline (`docs/LAUNCH_PLAN_JUNE16.md`).

## Where the full findings are
`docs/WORKFLOW_AND_TIER_FIT_AUDIT_2026-12-15.md`: product by product table, tier ladder, workflow joins, the page crawl, and a suggested order. The launch checklist lives at the top of `docs/NXQ_RUNTIME_HANDOFF.md` (no row moved overnight).

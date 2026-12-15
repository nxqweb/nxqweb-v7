# Product gating design (draft for owner decision, written 2026-12-15)

**Status (2026-12-15): Decision 1 SETTLED, Option A (decision G2 in `docs/OWNER_DECISIONS_2026-12.md`).** Built as draft 25 and promoted to migration 312 on 2026-12-15 (`supabase/migrations/312_client_products_and_booking_gate.sql`, Booking only so far; the portal wiring is in `src/components/QuickLinks.tsx`); NOT applied to staging yet. Decisions 2 and 3 follow the defaults below: the check runs in the database functions with a portal read for display, and test clients keep Booking through an owner-added Booking row (the backfill gives one to every client that already has a booking page) instead of a separate test-only bypass. *(Original status when written: design only.)* Starts from decision G1 in `docs/OWNER_DECISIONS_2026-12.md` (Booking stays open for staging test clients only; per-client gating is a launch blocker) and finding 1 of `docs/WORKFLOW_AND_TIER_FIT_AUDIT_2026-12-15.md`.

## The problem in one paragraph
Booking and Members screens are open to every client because they sit behind one global switch, and the database functions only check "is this a client with a project". The catalog treats Booking, Commerce and the rest as separate products. The data model gives each client ONE product family and ONE tier. Entitlement rows exist only for the business family. So today there is no way to say "this client bought Booking".

## What must be true when it is done
1. A client who did not get a product cannot see its card in the portal.
2. The same client cannot use it by typing the address or calling the database directly (the database functions must check, not just the screens).
3. A change of tier or a pause/cancel takes effect without a deploy.
4. Test (QA) clients still pass, as they do for the website feature check (migration 265).
5. Every gate has a planted-bug control run, like the rest of the booking and stock work.

## Decision 1: how a client "has" a product
- **Option A (my pick): add-on rows per client.** A small table says which products a client has (client, product, tier, status). One client can then hold several products, matching the per-product subscription the owner described. Needs one new table and RLS, a migration (gated), and a plan-change flow that adds instead of replaces. Biggest change, cleanest model.
- **Option B: reuse the one family + tier and add feature rows.** Keep one family per client; give the business family extra feature keys (for example booking, members) that tiers can include. Smallest change, reuses `client_feature_access`, but then Booking is a feature of Business, not a separate product, which conflicts with separate per-product subscriptions.
- **Option C: separate project per product.** A second project (the model already stores a family on each project) represents the second product. Works with today's tables, but the booking function picks the newest project, so it needs a fix, and billing per project is not built.

## Decision 2: where the check runs
Always in the database function (so the address-bar and direct-call routes are closed), plus a portal read so cards hide cleanly. The screen check is only for tidy display.

## Decision 3: who gets the screens during testing
Keep a small "test clients" allow path (the QA-only flag already exists) so staging tests keep working without real entitlements.

## Build order once decided (all local until a gated step)
1. Draft the migration and its SQL regression test on the local database, with planted-bug controls (draft in `docs/drafts/migrations/`, not promoted).
2. Add a read function the portal uses to show or hide cards.
3. Wire Booking first, then Members, then any other add-on screen switched on.
4. Dry run, owner approval, apply, read back (the usual flow).

## What this does NOT cover
Prices and billing per product (Stripe is not open until after the spending hold), and the public wording for multiple products on the plans page. Those are owner decisions listed in the morning plan.

## Questions for the owner
1. ~~Option A, B or C above?~~ Answered: A (2026-12-15).
2. When a business has two products, is the second one priced the same way as the first? (Answer in chat, not in this public file.)
3. Does any tier of the website product INCLUDE booking, or is it always a separate product?

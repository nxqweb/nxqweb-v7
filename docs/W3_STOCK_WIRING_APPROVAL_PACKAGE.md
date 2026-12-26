# W3 stock wiring: the approval package (DESIGN ONLY)

Written 2026-12-11. Nothing here is built or applied. It describes the gated change that makes a sale take stock from a location, so you can say yes or no to it as one package. It sits on top of `docs/W3_SALE_TAKES_STOCK_DESIGN.md` (the idea) and the parked draft `docs/drafts/migrations/20_shop_locations_and_stock.sql` (tables plus reserve, release, consume and return functions, tested locally, 52 planted-bug controls caught as of 2026-12-11).

**Honest timing note:** `docs/DEPLOY_DAY_PLAN.md` says no shop client needs per-location stock yet. This package is ready for the day one does; promoting it earlier only adds risk to the live money path. My recommendation is to keep it parked until a shop client asks.

## What the live code does today (read from the migrations on 2026-12-11)

Four places change stock. Only the first three have a location equivalent in draft 20.

| Moment | Where it lives | What it does to the product count |
|---|---|---|
| Order placed | `create_public_direct_payment_order`, migration 292 | locks the item, checks available (on hand minus reserved), then adds to reserved and logs a reservation |
| Order cancelled | `update_my_commerce_order`, migration 116 | lowers reserved and logs a release |
| Reservation expired unpaid | `release_expired_commerce_reservations`, migration 115 (also run on a schedule) | same release, then marks the order cancelled |
| Order delivered | `update_my_commerce_order`, migration 116 | lowers on hand and reserved, logs a sale, refuses if on hand is too low |

Not handled today even for plain stock: **a refund after delivery does not put the item back.** The status changes to refunded and nothing else.

## The design

1. **A switch per store, off by default.** New additive column on the store: `uses_locations` (default false). Every live store stays on the old path, byte for byte, until the owner turns a store on. The first deploy therefore changes nothing for anyone.
2. **The order remembers its location.** New additive column on the order: `location_id`. The checkout takes it inside the customer details, the same way migration 292 already carries the idempotency key, so no function signature changes. A store with exactly one active location uses it without asking; a store with several must be told which one; a missing choice is refused with a plain message, never guessed.
3. **Same three exits, new bookkeeping.** For a switched-on store the checkout reserves, the cancel and the expiry release, and delivery consumes, all at the order's location, by calling draft 20's functions. Their idempotency keys are built from the order and the item, so a retry or a cancel-versus-expiry race can never apply twice. The message a shopper sees for "not enough stock" stays the same wording as today.
4. **One source of truth.** See decision 1 below.
5. **Turning a store on is a checked step, not a flip.** A function refuses unless (a) the store has no open orders, so nothing was reserved the old way, and (b) every tracked item's stock across locations equals its current product count (or the owner places the existing stock into a first location as an opening balance). Otherwise totals would silently jump.
6. **Fulfilling from a different place** stays a manual transfer (remove from one, add to the other, both logged in one step). The transfer function now exists in draft 20 (`commerce_location_transfer_stock`: client-callable, free stock only, both log rows in one step, tested with planted-bug controls).
7. **Refunds and returns.** A refund keeps today's behaviour (no automatic restock, since the item may be damaged). The owner gets an explicit "return to stock" action that calls the return function, which already refuses to return more than the order sold.

## Decisions I need from you (none today)

1. **One source of truth, A or B.**
   - **A (recommended):** for a switched-on store, the location rows are the truth and the product's own counts become the sum over its locations, kept in step by a database trigger. Every existing page, report and check keeps reading the product counts and still works. Cost: a trigger that writes an existing table, so it needs the most careful tests (sums must match after every operation).
   - **B:** write to both the product count (existing code untouched) and the location rows. Smaller change, but two counts can drift apart; a daily reconciliation report would be needed.
2. **Refund returns stock automatically, or only through the explicit owner action?** My pick: explicit action only.
3. **A store with one active location uses it automatically?** My pick: yes.
4. **When to promote it:** only when a shop client needs per-location stock (my pick), or earlier?

## Apply order (when approved; never while you travel, never while paid orders are in flight)

1. Draft 20 alone as a numbered migration (new tables and functions, nothing calls them).
2. The two additive columns and the turn-on check function, still nothing calls anything.
3. The `create or replace` of the checkout, the status change and the expiry functions, each with an `if the store uses locations` branch. With the switch off for every store, behaviour is identical to today. This step is the live money path, so it follows `docs/COMMERCE_TEST_PLAN.md` and the rollback steps in `docs/ROLLBACK_AND_EMERGENCY_PLAN.md`.
4. Turn on one test store; run a full order cycle (place, pay confirm, deliver; place and cancel; place and let expire; two buyers racing for the last item).
5. Only then a real client, with the owner's go-ahead.

Rollback: set the switch off (allowed only when the store has no open orders) and, if needed, restore the three functions from migrations 292, 116 and 115. The new columns and tables are harmless when unused.

## Tests to write with it (local first, with planted-bug controls as for drafts 20 to 22)

- Switch off: all four moments behave exactly like today (the existing commerce tests stay green, unchanged).
- Switch on: reserve, cancel, expire and deliver move the location counts and, under A, the product counts equal the sum of locations after every step.
- Two buyers racing for the last unit: one wins, the other gets the same "not enough available stock" wording.
- Same checkout key twice reserves once; cancel then expire releases once.
- Missing or foreign location on a multi-location store is refused; another business's location is refused.
- Turning on is refused with open orders, and refused when location stock does not match the product counts.
- A client or shopper cannot call reserve, release, consume or return directly.
- Refund does not restock; the explicit return action restocks at most what the order sold.

## Not in this package

The portal pages to manage locations and stock, the shopper availability display, CSV import, and the scanner page. Those are separate local work and ship dark.

**Owner answers 2026-12-11:** decision 1 is Option A (location counts are the truth; the product counts become their sum, kept in step by a trigger) and decision 2 is no automatic restock on refund (explicit owner action only): both SETTLED for the design. Decisions 3 and 4 are still open. Settling the design is not approval to apply anything.

**Update 2026-12-11:** the explicit owner "return to stock" action now exists in draft 20 as `commerce_owner_return_to_stock` (client-callable; the order must be the client's own and delivered or refunded; the location the client's own; never more than that order sold at that location minus earlier returns; one key, optional note, logged). The service-only return function and this action share one internal core function that nobody can call directly. Not built: the portal button, an order-timeline entry for the return, and a same-store check (one store per client today; add one if a client can ever have several stores). Nothing applied.

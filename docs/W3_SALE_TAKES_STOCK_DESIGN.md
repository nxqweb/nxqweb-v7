# W3 design: a sale takes stock from a location (written 2026-12-10, design only; read against migrations 115, 116, 292; nothing changed)

Goal from the owner: when something is bought, the right location's stock goes down by itself, nobody retypes it, and out-of-stock items stop being sold.

## 1. How stock works today (verified by reading the migrations)
- At checkout (`create_public_direct_payment_order`, latest text in 292) the order does NOT lower physical stock. It RESERVES: `commerce_product_variants.reserved_quantity` goes up and a `reservation` movement is logged. A product is sellable while `inventory_quantity - reserved_quantity >= qty` (policy `deny`).
- Fulfillment (migration 116 transitions) turns a reservation into a real decrease (`inventory_quantity` down, `reserved_quantity` down); cancelling releases the reservation. The order function is idempotent by key (292) and takes a lock per store.
- So there are three moments: reserve (order placed), consume (fulfilled or picked up), release (cancelled).

## 2. What draft 20 is missing for this (found while reading, to fix BEFORE promotion)
**UPDATE 2026-12-10: fixed in the parked draft.** Draft 20 now has per-location `reserved_quantity`, reasons `reserve` and `release`, order-path-only reserve and release functions (service role only, idempotent), availability from quantity minus reserved, and a rule that on-hand stock cannot drop below what is reserved. Local database test passes and 21 planted-bug controls are all caught. **UPDATE 2026-12-11:** draft 20 now also has the two remaining stock steps as order-path-only functions (service role only, idempotent by key): `commerce_location_consume_stock` (a reservation becomes a real sale; on-hand and reserved fall together; only reserved stock can be sold) and `commerce_location_return_stock` (adds back on-hand; must name the order; never more than that order sold at that location minus earlier returns). Local database test passes and the planted-bug controls cover them. STILL NOT done, and gated because they touch the live money path or existing tables: calling reserve, consume, release and return from `create_public_direct_payment_order` (292) and the fulfilment transitions (116); choosing the location on the order; and the sum-over-locations sync with `commerce_product_variants` counts (a trigger that writes an existing table). Nothing is applied.

Draft 20 has `quantity` per location and the movement reasons sale and return, but NO per-location reserved quantity, so it cannot express "ordered but not yet picked up". Add `reserved_quantity integer not null default 0 check (reserved_quantity >= 0 and reserved_quantity <= quantity)` to `commerce_location_stock`, make availability `quantity - reserved_quantity`, and add reasons `reserve` and `release`. Keep the rule that a client cannot use sale, return, reserve or release directly: only the order path may.

## 3. Design
1. **Two sources of truth is the danger.** Pick one: for a store that uses locations, LOCATION stock is the truth, and `variants.inventory_quantity` and `reserved_quantity` become the SUM over locations, kept in step by a trigger on `commerce_location_stock` (so every existing page, report and the order function keep reading the totals and still work). A store with no locations keeps working exactly as today (a flag `uses_locations` on the storefront, default false).
2. **Which location sells?** The order carries a location: pickup orders name the pickup store; ship orders use the store's default shipping location. A checkout with no location on a `uses_locations` store is refused with a clear message, never guessed.
3. **Reserve, consume, release at that location**, in the same transactions and under the same lock and idempotency key as today (292), writing `reserve`, `sale` and `release` movements. Fulfilled-from-a-different-location is a manual transfer: two logged movements (remove from A, add to B) in one function, never an edit.
4. **Availability for shoppers** (`commerce_public_availability`) shows per location "in stock, low or out" from `quantity - reserved_quantity`, so a reserved last item shows as out.
5. **In-store sales (the "scan and it updates" wish):** three routes, in order of effort: (a) the owner or staff records a sale in the portal (calls the same consume path); (b) a simple scanner page for a phone camera (barcode column already exists on variants); (c) a register or inventory-system integration, per customer, Enterprise only. Until one exists, in-store sales are counted by manual counts.
6. **Overselling:** never negative; the last unit goes to whichever order holds the lock first; the other gets the clear "not enough available stock" message.

## 4. Tests to write first (then the SQL)
Two buyers racing for the last unit (one wins); retry with the same key reserves once; cancel releases; fulfill consumes and totals match the sum; a store with no locations behaves exactly as before (the existing commerce tests stay green); checkout without a location on a locations store is refused; shopper availability reflects reservations; a client cannot call reserve, release or sale directly; totals trigger keeps `variants` equal to the sum after every kind of change; planted-bug control per rule.

## 5. Gated
This changes `create_public_direct_payment_order` (migration 292 text) and the fulfillment transitions (116), which are the live money path: promote only with the owner's explicit approval, after the existing commerce test plan (`docs/COMMERCE_TEST_PLAN.md`) is re-run, and never while paid orders are flowing without a rollback plan (`docs/ROLLBACK_AND_EMERGENCY_PLAN.md`).

**2026-12-11:** the gated wiring is now written up as one approval package: `docs/W3_STOCK_WIRING_APPROVAL_PACKAGE.md`.

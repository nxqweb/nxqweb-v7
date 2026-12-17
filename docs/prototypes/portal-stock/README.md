# Portal stock page sketch (2026-12-11)

A standalone page, not connected to the live portal, any data or any server. Open `index.html` in a browser. Everything (the products, the places, the orders) is invented and lives only in the page.

It shows how a shop owner could manage stock across places: for each product, one card per place with on hand, reserved and free counts, a Low or Out badge, what shoppers see for that place (the public label) and the private storage label that is never shown; and one form for the things that happen to stock: received a delivery, counted the shelf, damaged or lost, moved to another place, and "return to stock" for a refunded order. The recent-changes list mirrors the movement log.

The rules are the ones in the parked draft `docs/drafts/migrations/20_shop_locations_and_stock.sql`: stock never goes below zero or below what is reserved, only free stock can move, a move never changes the total, a count logs only the difference, and a return can never exceed what that order sold (owner decision S2: refunds never restock automatically). The messages use the draft's own wording. The real screen would call that draft's functions, which exist on no live project until the gated migration is approved and applied (`docs/W3_STOCK_WIRING_APPROVAL_PACKAGE.md`).

Open questions for the owner: whether a one-place shop should see the place cards at all (probably just a single total); whether the low-stock threshold is edited on this page; whether "damaged or lost" needs a reason list (damaged, theft, correction) as the draft has.

Checked 2026-12-11 in a real browser (desktop, 390 px phone, dark mode, right-to-left): no console errors, no sideways scroll; every rule above gives its message (move more than is free, move to the same place, remove below reserved, count below reserved, matching count changes nothing, return more than sold); every control has a name and Tab reaches all of them. Not checked on a real phone or with a screen reader.

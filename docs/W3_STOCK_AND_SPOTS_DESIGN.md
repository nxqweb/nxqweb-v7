# W3 design: stock, locations and spots for shops (written 2026-12-09, design only; working names Shop / Shop + Stores / Mega Catalog)

Nothing here is built. It needs a numbered migration (gated) drafted first under `docs/drafts/migrations/` with a local-Postgres test, like the other drafts.

## 1. Levels
| Level | Setup question | What it adds |
|---|---|---|
| Shop | "Do you have a physical place?" No | online products, variants, stock count, orders |
| Shop + Stores | Yes, and how many | stock per location; a public "where to find it" label; a private storage spot |
| Mega Catalog | A very large catalog or many locations | import feeds, aisle and bay maps, fast availability lookups, staff roles; usually a per-customer integration |

## 2. Data (sketch)
`shop_locations(id, client_id, name, address fields, timezone)`, `shop_spots(id, location_id, public_label, private_label, kind)`, `shop_stock(variant_id, location_id, spot_id, quantity, low_threshold)` with `quantity >= 0`, and `shop_stock_movements(id, variant_id, location_id, delta, reason, order_id, actor, created_at)` where `reason` is one of sale, return, received, count, damaged, theft, correction. The public store reads only `public_label`; `private_label` never leaves the owner and staff side (row access rules plus a test that proves the public view cannot return it).

## 3. Rules
1. A sale takes stock from the chosen location in the SAME database step that records the order; repeating the same order message takes stock once (the existing idempotency pattern from migration 292).
2. Stock cannot go below zero; the buy button for a location with none is hidden or says "not at this location".
3. Manual changes need a reason and are logged with who made them. Theft or damage is a normal reason, not a special case.
4. Low stock creates a notice and a reorder-list line; the daily summary (W9) reports it.
5. Cross-client access is impossible by row rules, tested with two fake clients.
6. Import: CSV with a fixed header (sku, location, public label, private label, quantity); the import shows a preview and rejects the whole file on any bad row.

## 4. Honest limits
In-store scans reduce stock only if something sends the sale to us: a register integration, our own scanner page, or manual entry. Without one, the plan is manual counts plus online sales. Mega Catalog pilots start with one real customer and one integration.

## 5. Update 2026-12-10: the first database draft exists (parked)
`docs/drafts/migrations/20_shop_locations_and_stock.sql` (with sidecar test and a planted-bug control `scripts/control-draft-shop-stock.mjs`) implements section 2 and rules 2, 3, 4 (low-stock list) and 5 of section 3: locations, spots, per-location stock, a movement log, client-only adjust and count functions, a shopper availability function and a low-stock list. It is additive and NOT applied.
**Still NOT covered, on purpose:** (1) a sale taking stock from a location (rule 1) needs a gated change to the existing order path, to be designed against migration 292; (2) the CSV import (rule 6); (3) the portal pages and the shopper page that call these functions; (4) staff roles for Mega Catalog. Promotion to a real migration number and any apply are owner-gated.

## 6. Update 2026-12-10: the CSV checker exists (not wired)
`supabase/functions/_shared/stock-csv.mjs` (test `scripts/test-stock-csv.mjs`, 17 planted-bug controls `npm run test:stock-csv-control`) is rule 6: header `sku,location,public_label,private_label,quantity,low_threshold`; one bad row rejects the whole file; errors give line and field (first 50); limits of 1 MB and 5000 rows; no formula starters (`= + - @`), markup or hidden characters; duplicates refused; whole numbers only. It checks a file and returns rows; it does not touch any database. The import function that matches SKUs to products, creates locations and spots and calls the stock functions is still to be designed and is gated.

## 7. Update 2026-12-10: reservations
Reading the order path showed draft 20 lacks per-location RESERVED stock; `docs/W3_SALE_TAKES_STOCK_DESIGN.md` lists the fix to make before promotion and the full design for a sale taking stock from a location.

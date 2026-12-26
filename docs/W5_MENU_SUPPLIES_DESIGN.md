# W5 design: menu supplies and "sold out" (written 2026-12-10, design only; builds on migrations 270 and 271, nothing changed)

## 1. What exists
A store can be set to "Menu only" (migration 271): customers see items with prices and descriptions, with no cart and no stock, and are told how to order (call or email). Nothing tracks ingredients or hides an item.

## 2. Goal
A restaurant or cafe logs that it ran out of something and the menu stops showing the dishes that need it. It also gets a low-supply list so it knows what to buy.

## 3. Honest limit that shapes the design
In menu-only mode there are no online orders, so nothing can subtract supplies automatically when a dish sells. v1 therefore works from what staff TELL the system: "we ran out of X" and manual counts. Automatic use only becomes possible if the shop also takes orders through NXQX (a later level).

## 4. Design v1
1. **Supplies list:** name, unit (each, kg, litre), quantity on hand, low threshold, optional location (so a multi-location shop keeps its own counts; reuse the locations from draft 20 when they exist).
2. **Dish links:** each menu item can list the supplies it needs (and how much per portion if the owner wants to; amount optional in v1).
3. **Sold out rules:** an item is "sold out today" if (a) staff toggled it off ("86"), or (b) any supply it needs is marked out or at zero. The public menu shows it greyed with "sold out today", or hides it, per the owner's choice. A daily reset option clears manual toggles at a set time in the shop's own time zone.
4. **"We ran out" button** on the supply row: sets it to zero in one tap and logs who and when; "restocked" sets a counted amount.
5. **Low-supply list and reorder list:** supplies at or under their threshold, in the portal and in the daily summary (W9). Ordering from a supplier is NOT built; the list is the output (copy or print).
6. **AI daily debrief (later, needs the AI key):** one short note: what ran out, what is low, which dishes were off the menu and for how long.

## 5. Data (sketch, for a later parked draft)
`menu_supplies(id, client_id, storefront_id, location_id null, name, unit, quantity, low_threshold, out_flag, updated_at)`, `menu_item_supplies(menu_item_id, supply_id, amount null)`, `menu_supply_events(id, supply_id, delta or set_to, reason, actor, created_at)`, and a public function that returns each item's `available` flag without any supply quantities. Same patterns as draft 20: client-only writes through functions, RLS on, public function leaks no private data.

## 6. Tests to write first
An item with one out supply is sold out; restocking brings it back; a manual 86 wins over stock; the daily reset runs in the shop's time zone including clock-change days; the public function shows no quantities or supply names; another client's supplies are invisible; the event log adds up; planted-bug controls.

## 7. Gated
A migration, portal pages and a public menu change (site deploy). Whether menu shops will also take orders through NXQX (which makes automatic use possible) is a product decision, D9.

// "My places" stock page (src/lib/locationStock.ts, pages/ClientCommerceLocationStock*.tsx, migration 307). Offline: no database.
import fs from "node:fs";
import { BADGE_LABELS, checkChange, checkLowMark, checkPlace, checkSpot, checkTransfer, createLocationStockGateway, freeOf, friendlyStockError, newStockKey, stockBadge } from "../src/lib/locationStock.ts";

let failures = 0;
function check(name, ok) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; }
const read = (p) => fs.readFileSync(p, "utf8");
const row = (quantity, reserved, lowThreshold = 0) => ({ locationId: "l", variantId: "v", quantity, reserved, lowThreshold });

check("free stock is on hand minus held, never below zero", freeOf(row(10, 3)) === 7 && freeOf(row(2, 5)) === 0);
check("Out, Low and In stock follow free stock and the business's own low mark", stockBadge(row(5, 5)) === "out" && stockBadge(row(0, 0)) === "out" && stockBadge(row(5, 0, 5)) === "low" && stockBadge(row(5, 0, 4)) === "ok" && stockBadge(row(6, 2, 4)) === "low" && stockBadge(row(5, 0, 0)) === "ok" && BADGE_LABELS.low === "Low");
check("received stock adds, and a minus sign is refused", JSON.stringify(checkChange("received", "5", row(0, 0))) === '{"amount":5}' && "error" in checkChange("received", "-5", row(10, 0)) && "error" in checkChange("received", "0", row(0, 0)));
check("damaged or lost takes off (typed as a plain number), never more than is free", JSON.stringify(checkChange("damaged", "3", row(10, 2))) === '{"amount":-3}' && JSON.stringify(checkChange("theft", "-3", row(10, 2))) === '{"amount":-3}' && "error" in checkChange("damaged", "9", row(10, 2)) && "error" in checkChange("theft", "1", undefined));
check("a count is the new total: zero is fine, below the held amount is refused", JSON.stringify(checkChange("count", "0", row(4, 0))) === '{"amount":0}' && "error" in checkChange("count", "1", row(4, 2)) && JSON.stringify(checkChange("count", "2", row(4, 2))) === '{"amount":2}' && "error" in checkChange("count", "-1", row(4, 0)));
check("a correction takes a + or - and cannot drop below what is held", JSON.stringify(checkChange("correction", "+2", row(4, 0))) === '{"amount":2}' && JSON.stringify(checkChange("correction", "-2", row(4, 2))) === '{"amount":-2}' && "error" in checkChange("correction", "-3", row(4, 2)) && "error" in checkChange("correction", "0", row(4, 0)));
check("only whole numbers are accepted", ["", "abc", "1.5", "1e3", " ", "1234567", "5 5"].every((t) => "error" in checkChange("received", t, row(0, 0))));
check("a move needs two different places and no more than the free stock", "error" in checkTransfer("", "b", "1", row(5, 0)) && "error" in checkTransfer("a", "a", "1", row(5, 0)) && "error" in checkTransfer("a", "b", "0", row(5, 0)) && "error" in checkTransfer("a", "b", "6", row(5, 0)) && "error" in checkTransfer("a", "b", "4", row(5, 2)) && "error" in checkTransfer("a", "b", "1", undefined) && JSON.stringify(checkTransfer("a", "b", "3", row(5, 2))) === '{"qty":3}');
check("database words become plain ones and raw text never leaks", /below zero/.test(friendlyStockError("Stock cannot go below zero.")) && /held for open orders/.test(friendlyStockError("Stock cannot go below what is already reserved.")) && /not enough free stock/i.test(friendlyStockError("Not enough free stock to move.")) && !/relation|syntax|constraint/i.test(friendlyStockError("violates check constraint commerce_location_stock_check")));
check("keys are 8 to 100 characters and different each time", newStockKey().length >= 8 && newStockKey().length <= 100 && newStockKey() !== newStockKey());

const sql = read("supabase/migrations/307_shop_locations_and_stock.sql");
const arg = (name) => sql.match(new RegExp(`function public\\.${name}\\(([^)]*)\\)`))?.[1] ?? "";
const seen = [];
const table = (name, data) => ({ select: (cols) => { seen.push({ table: name, cols }); const chain = { eq: () => chain, order: () => chain, limit: async () => ({ data, error: null }), then: (res) => res({ data, error: null }) }; return chain; } });
const fake = {
  rpc: async (n, a) => { seen.push({ name: n, args: a }); return n === "get_my_commerce_inventory" ? { data: { items: [{ variant_id: "v1", product_name: "Candle", variant_title: "Default Title" }, { variant_id: "v2", product_name: "Soap", variant_title: "Lavender" }] }, error: null } : { data: { ok: true }, error: null }; },
  from: (t) => table(t, t === "commerce_locations" ? [{ id: "l1", name: "Shop", city: "Austin", address_line: "1 Main St", region: "TX", country_code: "US", is_active: true }, { id: "l2", name: "Old stall", city: "", is_active: false }] : t === "commerce_spots" ? [{ id: "s1", location_id: "l1", kind: "shelf", public_label: "Front shelf", private_label: "back room 3" }] : t === "commerce_location_stock" ? [{ location_id: "l1", variant_id: "v1", quantity: 5, reserved_quantity: 1, low_threshold: 2, spot_id: "s1" }] : [{ id: "m1", location_id: "l1", variant_id: "v1", delta: 5, quantity_after: 5, reason: "received", note: "", created_at: "2026-12-11T10:00:00Z" }]),
};
const gateway = createLocationStockGateway(fake);
const loaded = await gateway.load();
check("the page's data is built from the places, stock, log and the existing inventory list", loaded.places[0].name === "Shop" && loaded.variants[0].label === "Candle" && loaded.variants[1].label === "Soap · Lavender" && loaded.stock[0].reserved === 1 && loaded.movements[0].reason === "received");
await gateway.change({ locationId: "l1", variantId: "v1", kind: "damaged", amount: -2, note: "", key: "ui-abcdefgh" });
await gateway.change({ locationId: "l1", variantId: "v1", kind: "count", amount: 7, note: "shelf", key: "ui-abcdefgi" });
await gateway.transfer({ fromId: "l1", toId: "l2", variantId: "v1", qty: 2, note: "", key: "ui-abcdefgj" });
const call = (n) => seen.find((s) => s.name === n);
const argsOk = (n) => Object.keys(call(n).args).every((k) => arg(n).includes(`${k} `));
check("adjust, count and transfer use the database functions' own argument names", ["commerce_location_adjust_stock", "commerce_location_count_stock", "commerce_location_transfer_stock"].every(argsOk) && call("commerce_location_adjust_stock").args.p_reason === "damaged" && call("commerce_location_count_stock").args.p_counted === 7);
check("the page reads only the business's own places, spots, stock and log, private labels only from its own spots, and writes only through functions", seen.filter((s) => s.table).every((s) => ["commerce_locations", "commerce_spots", "commerce_location_stock", "commerce_location_stock_movements"].includes(s.table)) && seen.filter((s) => s.cols && /private_label/.test(s.cols)).every((s) => s.table === "commerce_spots") && !seen.some((s) => s.name === "commerce_public_availability"));
check("a database error is thrown, never swallowed", await createLocationStockGateway({ rpc: async () => ({ data: null, error: { message: "Stock cannot go below zero." } }), from: fake.from }).change({ locationId: "l", variantId: "v", kind: "damaged", amount: -1, note: "", key: "ui-12345678" }).then(() => false, (e) => /below zero/.test(e.message)));
check("every function the page calls is for signed-in clients and closed to visitors", ["commerce_location_adjust_stock", "commerce_location_count_stock", "commerce_location_transfer_stock"].every((fn) => new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated`).test(sql) && new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon`).test(sql)));

check("the one switch is OFF (null) while 307 is not applied, with no link anywhere", /locationStockGateway: LocationStockGateway \| null = null;/.test(read("src/lib/locationStockConfig.ts")) && !/commerce\/places/.test(read("src/lib/quickLinks.ts")) && !/commerce\/places/.test(read("src/components/CommerceNav.tsx")));
check("the route is registered in App.tsx", /path === "\/client\/commerce\/places"\) return <ClientPlacesRoute \/>/.test(read("src/App.tsx")));
const page = read("src/pages/ClientCommerceLocationStock.tsx");
check("the page says selling does not take stock from a place yet, and that shoppers never see the numbers", /does not take stock from a place yet/.test(page) && /Shoppers never see these numbers/.test(page));
check("the page keeps one key per attempt and renews it after a success (a double click cannot apply twice)", /keyRef = useRef\(newStockKey\(\)\)/.test(page) && /keyRef\.current = newStockKey\(\)/.test(page) && /moveKeyRef\.current = newStockKey\(\)/.test(page) && /if \(busy\) return false;/.test(page));

// ---- Setup half (migration 310): places, spots, low-stock marks ----
check("loading also gives the spots and splits switched-off places from active ones", loaded.places.length === 1 && loaded.closedPlaces.length === 1 && loaded.closedPlaces[0].name === "Old stall" && loaded.places[0].address === "1 Main St" && loaded.places[0].country === "US" && loaded.spots[0].privateLabel === "back room 3" && loaded.stock[0].spotId === "s1");
const sql310 = read("supabase/migrations/310_shop_places_setup.sql");
const arg310 = (name) => sql310.match(new RegExp(`function public\\.${name}\\(([^)]*)\\)`))?.[1] ?? "";
seen.length = 0;
await gateway.savePlace({ locationId: null, name: " Market stall ", address: "", city: "Austin", region: "", country: "US", isActive: true });
await gateway.savePlace({ locationId: "l1", name: "Shop", address: "1 Main St", city: "Austin", region: "TX", country: "", isActive: false });
await gateway.saveSpot({ locationId: "l1", spotId: null, kind: "aisle", publicLabel: "Aisle 2", privateLabel: "" });
await gateway.setStockSettings({ locationId: "l1", variantId: "v1", lowThreshold: 3, spotId: null });
const saves = seen.filter((x) => x.name === "commerce_location_save");
check("save place, save spot and set stock settings use the database functions' own argument names", ["commerce_location_save", "commerce_spot_save", "commerce_location_set_stock_settings"].every((n) => seen.filter((x) => x.name === n).every((x) => Object.keys(x.args).every((k) => arg310(n).includes(`${k} `)))) && saves.length === 2);
check("a new place sends a null id and trimmed values, blanks become null, and no time zone is forced", saves[0].args.p_location_id === null && saves[0].args.p_name === "Market stall" && saves[0].args.p_address_line === null && saves[0].args.p_city === "Austin" && saves[0].args.p_timezone === null && saves[0].args.p_is_active === true && saves[1].args.p_is_active === false && saves[1].args.p_country_code === null);
check("an empty spot label is sent as null, never as an empty string", seen.find((x) => x.name === "commerce_spot_save").args.p_private_label === null && seen.find((x) => x.name === "commerce_spot_save").args.p_spot_id === null && seen.find((x) => x.name === "commerce_location_set_stock_settings").args.p_spot_id === null);
const place = (o = {}) => ({ locationId: null, name: "Stall", address: "", city: "", region: "", country: "", isActive: true, ...o });
check("a place needs a name of 1 to 120 characters, limits match the database, and the country is two capital letters", "ok" in checkPlace(place()) && "error" in checkPlace(place({ name: "  " })) && "error" in checkPlace(place({ name: "x".repeat(121) })) && "error" in checkPlace(place({ address: "x".repeat(201) })) && "error" in checkPlace(place({ city: "x".repeat(101) })) && "error" in checkPlace(place({ region: "x".repeat(101) })) && "error" in checkPlace(place({ country: "usa" })) && "error" in checkPlace(place({ country: "us" })) && "ok" in checkPlace(place({ country: "US" })) && "ok" in checkPlace(place({ country: "" })));
const spot = (o = {}) => ({ locationId: "l", spotId: null, kind: "shelf", publicLabel: "A", privateLabel: "", ...o });
check("a spot needs a public or a private label, within 80 and 120 characters, and a real kind", "ok" in checkSpot(spot()) && "ok" in checkSpot(spot({ publicLabel: "", privateLabel: "back" })) && "error" in checkSpot(spot({ publicLabel: " ", privateLabel: " " })) && "error" in checkSpot(spot({ publicLabel: "x".repeat(81) })) && "error" in checkSpot(spot({ privateLabel: "x".repeat(121) })) && "error" in checkSpot(spot({ kind: "garage" })));
check("the low-stock mark is a whole number from 0 to 100000 and blank means 0", JSON.stringify(checkLowMark("")) === '{"value":0}' && JSON.stringify(checkLowMark(" 5 ")) === '{"value":5}' && JSON.stringify(checkLowMark("100000")) === '{"value":100000}' && ["100001", "-1", "1.5", "abc", "1234567"].every((t) => "error" in checkLowMark(t)));
check("the new database words become plain ones", /at most 20/.test(friendlyStockError("You can have at most 20 active places.")) && /already have a place/.test(friendlyStockError("You already have a place with that name.")) && /still has stock/.test(friendlyStockError("This place still has stock. Move it or count it down to zero first.")) && /Set up your store/.test(friendlyStockError("Set up your store first.")) && !/jsonb|ERROR|42/.test(friendlyStockError("ERROR: 42703 something")));
check("the setup functions are for signed-in clients only and closed to visitors", ["commerce_location_save", "commerce_spot_save", "commerce_location_set_stock_settings"].every((fn) => new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated`).test(sql310) && new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon`).test(sql310) && !new RegExp(`to anon`).test(sql310)));
const setup = read("src/components/ClientPlacesSetup.tsx");
check("the setup half is wired into the page, says the private label is never shown to shoppers, and warns before a place with stock is switched off", /<ClientPlacesSetup /.test(page) && /never shown to shoppers/.test(setup) && /only works when nothing is in stock there/.test(setup) && /MAX_ACTIVE_PLACES/.test(setup) && !/Your Terium team adds them/.test(page));
check("the setup half only calls the three setup functions through the gateway, never the database directly", /gateway\.savePlace/.test(setup) && /gateway\.saveSpot/.test(setup) && /gateway\.setStockSettings/.test(setup) && !/supabase|\.rpc\(|\.from\(/.test(setup));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll location stock checks passed.");

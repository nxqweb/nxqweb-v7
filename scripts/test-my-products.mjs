// Offline test: the portal reads "what did this client buy" safely (src/lib/myProducts.ts, draft 25's list_my_products), 2026-12-15.
// The rule that matters: only a CLEAR answer from the database hides a card. A missing function, an error or junk keeps today's cards, so a paying client never loses a link
// because the database is behind the site.
import fs from "node:fs";
import { productsFromRows, showsProduct, unknownProducts } from "../src/lib/myProducts.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const business = { product: "business", tier: "starter", status: "active", usable: true };
const booking = { product: "booking", tier: "starter", status: "active", usable: true };

check("junk answers count as unknown (keep today's cards)", [null, undefined, "x", 5, { product: "booking" }].every((v) => productsFromRows(v).known === false));
check("an unknown answer shows every product (the database is behind the site)", showsProduct(unknownProducts, "booking") && showsProduct(unknownProducts, "members"));
check("a clear answer without Booking hides the Booking card", !showsProduct(productsFromRows([business]), "booking"));
check("a clear empty answer hides the Booking card too", productsFromRows([]).known && !showsProduct(productsFromRows([]), "booking"));
check("a client with Booking keeps the card", showsProduct(productsFromRows([business, booking]), "booking"));
check("a paused Booking keeps the card (the page explains the pause); a cancelled one hides it", showsProduct(productsFromRows([{ ...booking, status: "paused", usable: false }]), "booking") && !showsProduct(productsFromRows([{ ...booking, status: "cancelled" }]), "booking"));
check("rows with odd product names are dropped, not trusted", productsFromRows([{ product: "<b>booking</b>", status: "active" }, { product: "", status: "active" }, null, 7]).items.length === 0);
check("usable is only true when the database says exactly true", productsFromRows([{ ...booking, usable: "true" }]).items[0].usable === false && productsFromRows([booking]).items[0].usable === true);

// The portal wiring (parked as a patch until draft 25 became migration 312 on 2026-12-15) now lives in the real component.
const added = fs.readFileSync("src/components/PortalFindBar.tsx", "utf8");
const commerceCards = fs.readFileSync("src/components/QuickLinks.tsx", "utf8");
const read = fs.readFileSync("src/lib/myProductsRead.ts", "utf8"); // moved out of the component on 2026-12-17 so the portal "Find anything" bar can share the same single read
check("the portal asks list_my_products once per page load and treats any failure as unknown", /rpc\("list_my_products"\)/.test(read) && /productsRead \?\?=/.test(read) && /res\.error \? unknownProducts/.test(read) && /\(\) => unknownProducts\)/.test(read) && /import \{ readMyProducts \} from "..\/lib\/myProductsRead";/.test(added) && !/rpc\("list_my_products"\)/.test(added));
check("Booking shows up in the portal search only with BOTH the Booking switch and the product", /hasBooking = Boolean\(ownerBookingGateway\) && showsProduct\(products, "booking"\)/.test(added) && /booking: hasBooking/.test(added));
check("the cards under the Commerce pages do not ask which products a client has (they show no Booking card)", !/readMyProducts|ownerBookingGateway|ownerMembershipGateway/.test(commerceCards));
check("a real migration defines list_my_products (the source may only call functions a migration defines)", fs.readdirSync("supabase/migrations").some((f) => /^312_client_products/.test(f) && /function public\.list_my_products\(/.test(fs.readFileSync(`supabase/migrations/${f}`, "utf8"))));
check("the parked patch is gone now that it is applied", !fs.existsSync("docs/drafts/patches/25_portal_products.patch"));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll my-products checks passed (offline).");
process.exit(failures ? 1 : 0);

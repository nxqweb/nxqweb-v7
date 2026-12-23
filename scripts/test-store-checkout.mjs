// Offline test: the rules of the store's own checkout page (src/lib/storeCheckout.ts): its address, the address boxes, what is missing, and what this tab remembers.
import fs from "node:fs";
import * as c from "../src/lib/storeCheckout.ts";

let failures = 0;
const check = (name, ok, detail = "") => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const read = (path) => fs.readFileSync(path, "utf8");
const place = { street: " 1  Main St ", apt: "Unit 4", city: "Springfield", region: "IL", zip: "62701" };
const form = { name: "Sam Shopper", email: "sam@example.com", phone: "", address: "" };

check("the checkout has its own address and nothing else is mistaken for it", c.checkoutPath("maple") === "/store/maple/checkout" && c.viewFromPath("/store/maple/checkout") === "checkout" && c.viewFromPath("/store/maple/checkout/") === "checkout" && ["/store/maple", "/store/checkout", "/store/maple/account", "/store/maple/checkout/more"].every((path) => c.viewFromPath(path) === "shop"));
const route = /if \((\/.*\/)\.test\(path\)\) return <PublicCommerceStorefront \/>/.exec(read("src/App.tsx"));
const matches = (path) => new RegExp(route[1].slice(1, -1)).test(path);
check("the app opens the store page for both addresses and for no other", matches("/store/maple") && matches("/store/maple/checkout") && !matches("/store/maple/account") && !matches("/store/maple/other"));

check("the boxes become the one address line the order has always used", c.composeAddress(place) === "1 Main St, Unit 4, Springfield, IL 62701" && c.composeAddress({ ...place, apt: "", region: "" }) === "1 Main St, Springfield, 62701" && c.composeAddress(c.emptyAddress) === "");
check("a full address always fits the database's 1000 characters", c.composeAddress(Object.fromEntries(Object.entries(c.addressLimits).map(([key, max]) => [key, "x".repeat(max)]))).length <= 1000);

const missing = (...args) => Object.keys(c.checkoutProblems(...args)).join();
check("every missing box is named, in the order of the page", missing({ ...form, name: "", email: "" }, c.emptyAddress, true) === "email,name,street,city,zip" && c.problemOrder.join() === "email,name,street,city,zip");
check("nothing is missing when it is all there, when nothing ships, or when a saved address is used", missing(form, place, true) === "" && missing(form, c.emptyAddress, false) === "" && missing({ ...form, address: "9 Oak Rd" }, null, true) === "");
check("an odd email is caught", missing({ ...form, email: "sam@" }, place, true) === "email");

const kept = { name: "Sam", email: "sam@example.com", phone: "1", note: "Ring twice", place, changingAddress: true, delivery: "pickup" };
const raw = c.serializeDetails(kept, 1000);
const { at, ...same } = JSON.parse(raw);
check("typed details come back exactly as typed, and run out after a day", at === 1000 && JSON.stringify(c.restoreDetails(raw, 2000)) === JSON.stringify(same) && c.restoreDetails(raw, 1000 + 25 * 3_600_000) === null);
check("broken or strange stored text is ignored or made safe", ["{", "null", "[]", "5", null, '{"at":"x"}'].every((text) => c.restoreDetails(text, 2000) === null) && c.restoreDetails('{"at":1,"name":7,"place":"x","delivery":"drone","note":null}', 2)?.name === "" && c.restoreDetails(JSON.stringify({ at: 1, name: "x".repeat(999) }), 2).name.length === 160);

const page = read("src/pages/PublicCommerceStorefront.tsx");
check("details stay in this tab only, never in lasting storage, and are removed when an order goes through", !/localStorage\.[a-zA-Z]+\(keptDetailsKey/.test(page) && (page.match(/sessionStorage\.[a-zA-Z]+\(keptDetailsKey\(slug\)/g) || []).length === 3 && (page.match(/ forgetDetails\(\);/g) || []).length === 3);
check("an address from the shopper's account is not copied into the browser", !/address: form\.address/.test(page.slice(page.indexOf("serializeDetails({"), page.indexOf("Date.now()))", page.indexOf("serializeDetails({")))));
check("the other ways to pay read like a sentence", c.listWays([]) === "" && c.listWays(["PayPal"]) === "PayPal" && c.listWays(["PayPal", "Venmo"]) === "PayPal or Venmo" && c.listWays(["PayPal", "Venmo", "a payment link"]) === "PayPal, Venmo or a payment link");
check("the thank-you page greets by first name only", c.firstName("  Sam  Shopper ") === "Sam" && c.firstName("") === "");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll store checkout checks passed (offline).");
process.exit(failures ? 1 : 0);

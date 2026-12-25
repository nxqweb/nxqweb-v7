// Offline test: a client's store and booking page on their own website address (/shop and /book). The builder side is supabase/functions/_shared/site-parts.mjs, the app side src/lib/sitePlace.ts.
// The same thing in a real browser: scripts/manual/site-parts-e2e.mjs.
import fs from "node:fs";
import * as rules from "../supabase/functions/_shared/site-parts.mjs";
import { sitePaths } from "../supabase/functions/_shared/search-files.mjs";
import * as place from "../src/lib/sitePlace.ts";
import { checkoutPath, viewFromPath } from "../src/lib/storeCheckout.ts";
import { shopperAccountPath } from "../src/lib/shopperAccount.ts";
import { bookingWords, storeWords } from "../src/lib/clientPageWords.ts";

let failures = 0;
const check = (name, ok, detail = "") => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (path) => fs.readFileSync(path, "utf8");
const app = "https://app.example.com";
const open = { storefront: { store_slug: "maple", status: "active" }, booking: { public_slug: "maple-cuts", public_enabled: true, status: "ready" }, app };
const both = rules.chooseParts(open);

// ---- which parts a website shows
check("an open store and an open booking page both show", same(both, { shop: "maple", book: "maple-cuts", app }));
check("a store that is not open does not show", ["setup_pending", "draft", "review", "paused", "disabled"].every((status) => rules.chooseParts({ ...open, storefront: { store_slug: "maple", status } }).shop === ""));
check("a booking page that is not public or not ready does not show", rules.chooseParts({ ...open, booking: { ...open.booking, public_enabled: false } }).book === "" && rules.chooseParts({ ...open, booking: { ...open.booking, status: "paused" } }).book === "");
check("a part that is paused or ended does not show, the other one stays", ["paused", "cancelled"].every((status) => { const p = rules.chooseParts({ ...open, products: [{ product_family_slug: "commerce", status }, { product_family_slug: "booking", status: "active" }] }); return p.shop === "" && p.book === "maple-cuts"; }));
check("a client with only a website gets nothing new", !rules.hasParts(rules.chooseParts({ app })) && rules.rulesText(rules.chooseParts({ app })) === "" && rules.partsJson(rules.chooseParts({ app }), { name: "Maple" }) === "" && same(rules.partPaths(rules.chooseParts({ app })), []));
check("without our own address nothing is written, and a wrong one is refused", ["", "http://app.example.com", "https://app.example.com/x", "https://user:pass@app.example.com", "not an address"].every((bad) => !rules.hasParts(rules.chooseParts({ ...open, app: bad }))));
check("a name that could bend a rule is refused", ["a b", "../owner", "x/../owner", "maple\n/* https://bad.example.com 200", "Maple", ""].every((bad) => rules.chooseParts({ ...open, storefront: { store_slug: bad, status: "active" } }).shop === ""));

// ---- the rules
const text = rules.rulesText(both);
const lines = text.trim().split("\n").slice(1).map((line) => line.split(" "));
check("shop and booking lead to this client's own pages", text.includes(`/shop ${app}/store/maple/on-site 200`) && text.includes(`/shop/* ${app}/store/maple/:splat 200`) && text.includes(`/book ${app}/book/maple-cuts/on-site 200`));
check("every rule is a plain pass-on to our own address, and none is forced over a file of the website", lines.every(([from, to, status, ...rest]) => from.startsWith("/") && to.startsWith(`${app}/`) && status === "200" && !rest.length));
check("nothing of the portal, the owner pages or the sign-in is ever reachable there", same(lines.map(([from]) => from), ["/shop", "/shop/*", "/book", "/assets/*", "/brand/*", "/fonts/*"]));
check("only a store: no booking rule, and the other way round", !rules.rulesText({ ...both, book: "" }).includes("/book") && !rules.rulesText({ ...both, shop: "" }).includes("/shop"));
check("a website that asked not to be listed says so for these pages too", rules.rulesText(both, { listed: false }).includes("/store/maple/on-site-unlisted 200") && JSON.parse(rules.partsJson(both, { name: "Maple", listed: false })).listed === false);
check("rules somebody wrote by hand are recognized and never taken for ours", rules.isOurRules(text) && !rules.isOurRules("/old /new 301\n") && !rules.isOurRules(null));

// ---- the menu in the saved pages of both templates
for (const [template, files, onePage] of [["business-v1", ["index.html"], true], ["business-v2", ["index.html", "services.html", "about.html", "contact.html"], false]]) for (const file of files) {
  const html = read(`templates/${template}/${file}`);
  const done = rules.addPartLinks(html, both, { onePage });
  const menu = /<nav aria-label="Primary navigation"[\s\S]*?<\/nav>/.exec(done.html)[0];
  const order = [...menu.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => m[2]);
  check(`${template}/${file}: Shop and Book stand before Contact`, same(done.added, ["Shop", "Book"]) && same(order.slice(-3), ["Shop", "Book", "Contact"]), order.join(", "));
  const back = done.html.split("\n").filter((line) => !/href="\/(shop|book)"/.test(line)).join("\n");
  check(`${template}/${file}: nothing else on the page changed`, back === html);
  check(`${template}/${file}: a second run adds nothing twice`, rules.addPartLinks(done.html, both, { onePage }).html === done.html);
  check(`${template}/${file}: no part, no change`, rules.addPartLinks(html, { shop: "", book: "", app }, { onePage }).html === html);
  if (onePage) check("the one-page template hides its menu on phones, so the links also stand under the headline", (done.html.match(/class="secondary-button" href="\/(shop|book)"/g) || []).length === 2);
  const encoded = rules.addPartLinksToBase64(Buffer.from(html.replace("Your Business", "Café Ñandú")).toString("base64"), both, { onePage });
  check(`${template}/${file}: the same through the builder's text form, accents included`, Buffer.from(encoded.base64, "base64").toString("utf8") === rules.addPartLinks(html.replace("Your Business", "Café Ñandú"), both, { onePage }).html);
}
check("a page without the expected menu is left alone and reported", same(rules.addPartLinks("<p>hi</p>", both), { html: "<p>hi</p>", added: [], skipped: ["Shop", "Book"] }));
check("the site map lists the two pages", same(sitePaths(["home"], rules.partPaths(both)), ["/", "/shop", "/book"]));

// ---- what the app reads back
const options = { theme_key: "warm_earth", color_mode: "light", site_style: "modern", design: { fonts: "crafted", corners: "round", brand_color: "#c2185b" } };
const file = JSON.parse(rules.partsJson(both, { name: "Maple & Moss", brandLogo: { src: "./brand/logo.png", showName: false }, pageIds: ["home", "services", "contact"], options }));
const parts = place.readSiteParts(file);
check("what the builder writes is what the app reads", parts?.name === "Maple & Moss" && parts.logo === "/brand/logo.png" && parts.showName === false && parts.shop === "maple" && parts.book === "maple-cuts" && parts.home === app && parts.listed && parts.look.design.brand_color === "#c2185b");
check("the menu is the website's own menu, without pages that are off", same(parts.links.map((link) => link.href), ["/", "/services.html", "/contact.html"]) && same(place.readSiteParts(JSON.parse(rules.partsJson(both, { name: "M" }))).links.map((link) => link.href), ["/", "/#services", "/#about", "/#contact"]));
const bent = place.readSiteParts({ ...file, logo: "https://bad.example.com/x.png", links: [{ label: "x", href: "https://bad.example.com" }, { label: "x", href: "//bad.example.com" }, { label: "x", href: "javascript:alert(1)" }, { label: "x", href: "/../owner" }, { label: "ok", href: "/about.html" }] });
check("a bent file can not bring in another address or a script", bent.logo === "" && same(bent.links, [{ label: "ok", href: "/about.html" }]));
check("an empty, broken or foreign file means there is no such page", [null, "", [], {}, { name: "x" }, { name: "x", shop: "../owner" }, { shop: "maple" }, { ...file, app: "javascript:alert(1)" }, { ...file, app: "http://app.example.com" }].every((raw) => place.readSiteParts(raw) === null));

// ---- addresses
check("on our own address nothing changes", place.innerPath("/shop") === "/shop" && place.shownPath("/store/maple/checkout") === "/store/maple/checkout" && checkoutPath("maple") === "/store/maple/checkout");
place.setSitePlace(parts);
const pairs = [["/shop", "/store/maple"], ["/shop/checkout", "/store/maple/checkout"], ["/book", "/book/maple-cuts"]];
check("each address on the website is one page of the store or booking, both ways", pairs.every(([shown, inner]) => place.innerPath(shown) === inner && place.shownPath(inner) === shown && place.innerPath(`${shown}/`) === inner));
check("the request form too", place.innerPath("/shop/request") === "/store/request" && place.shownPath("/store/request?store=maple") === "/shop/request");
check("another store's addresses are never turned into this one's", place.shownPath("/store/other/checkout") === "/store/other/checkout" && place.shownPath("/book/other") === "/book/other" && place.shownPath("/store/request?store=other") === "/store/request?store=other");
check("no other address becomes a page there", ["/owner", "/client", "/portal/login", "/shop/owner", "/shop/checkout/x", "/book/maple", "/store/other"].every((path) => place.innerPath(path) === path && !place.isSitePath(path)));
check("checkout keeps working from the website's address", checkoutPath("maple") === "/shop/checkout" && viewFromPath("/shop/checkout") === "checkout" && viewFromPath("/shop") === "shop");
check("nobody signs in on a client's address: the account opens on ours, and /shop/account is no page", place.shownPath(shopperAccountPath("maple")) === `${app}/store/maple/account` && !place.isSitePath("/shop/account") && place.innerPath("/shop/account") === "/shop/account");
place.setSitePlace(place.readSiteParts({ ...file, shop: "" }));
check("only booking: /shop is not a page", place.innerPath("/shop") === "/shop" && place.innerPath("/book") === "/book/maple-cuts");
place.setSitePlace(null);

// ---- words for readers without scripts
const store = { store: { name: "Maple", currency: "USD" }, products: [{ id: "1", name: "Mug", slug: "mug", base_price: 12, variants: [] }] };
const booking = { display_name: "Maple Cuts", services: [{ name: "Haircut", duration_minutes: 30 }], hours: [] };
check("on a client's website the words are there and our address is not named as the main one", [storeWords(store, null, null, ""), bookingWords(booking, "")].every((page) => page.words.length > 20 && !/canonical|og:url|"url"|"target"/.test(page.head)));
check("on our own address everything is as before", /canonical/.test(storeWords(store, null, null, `${app}/store/maple`).head) && /"url":"https:\/\/app.example.com\/store\/maple#product-mug"/.test(storeWords(store, null, null, `${app}/store/maple`).head) && /"target"/.test(bookingWords(booking, `${app}/book/x`).head));

// ---- the builder
const builder = read("supabase/functions/build-business-website/index.ts");
check("the builder removes both files when the parts are off, and only when the rules are its own", /if \(parts\.ours\) \{[\s\S]*deleteRepoFile\([^)]*file, old\.sha/.test(builder) && /show: ours \? show : \{ \.\.\.show, shop: "", book: "" \}/.test(builder));
check("the builder asks only whether a page is open, never for a customer or an order", /select\("store_slug,status"\)/.test(builder) && /select\("public_slug,public_enabled,status"\)/.test(builder) && /select\("product_family_slug,status"\)/.test(builder));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed (offline).");
process.exit(failures ? 1 : 0);

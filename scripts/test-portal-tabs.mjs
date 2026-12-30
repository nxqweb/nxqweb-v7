// The client portal's tabs and the Account page. Offline: the real rules with made-up answers from the database.
// Pinned: a tab shows only for something the client has, every /client page belongs to exactly one tab, and the Account page never shows a guess (an unread number is not zero).
import fs from "node:fs";
import { hasUntilKnown, phoneTabKeys, portalTabs, tabForPath, tabsFor, whatClientHas } from "../src/lib/portalTabs.ts";
import { productsFromRows, unknownProducts } from "../src/lib/myProducts.ts";
import { clientFromRow, contactProblem, nextPayment, payCardFor, planIncludes, planStatus, planTitle, productLines, websiteAddress } from "../src/lib/accountView.ts";
import { meter, readUsage } from "../src/lib/accountUsage.ts";
import { productTiers } from "../src/lib/productCatalog.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const app = read("src/App.tsx");
const all = { assistant: true, attention: true, google: true, bookingLive: true, membersLive: true, receptionistLive: true, summaryLive: true };
const row = (product, status = "active", usable = status === "active") => ({ product, tier: "starter", status, usable });
const has = (rows, facts = {}) => whatClientHas(productsFromRows(rows), { liveWebsite: false, receptionist: false, ...facts });
const keys = (h, switches = all) => tabsFor(h, switches).map((tab) => tab.key).join(" ");

// ---------- which tabs ----------
check("a website client gets Website and Shield, nothing they did not buy", keys(has([row("business")])) === "home website shield account");
check("a store client gets Store, and no Website tab while no website of theirs is live", keys(has([row("commerce")])) === "home store account");
check("a store client whose website is live gets both", keys(has([row("commerce")], { liveWebsite: true })) === "home website store shield account");
check("Shield watches a website; a store client gets it once the form guard watches their forms too (2026-12-26: it only said there is no website yet)", keys(has([row("commerce")]), { ...all, formGuard: true }) === "home store shield account");
check("website, store and booking together give a tab each", keys(has([row("business"), row("commerce"), row("booking")])) === "home website store booking shield account");
check("a paused product keeps its tab, a cancelled one loses it", keys(has([row("business"), row("booking", "paused"), row("commerce", "cancelled")])) === "home website booking shield account");
check("the receptionist tab needs both the switch and the client's own yes", keys(has([row("business")], { receptionist: true })).includes("receptionist") && !keys(has([row("business")], { receptionist: true }), { ...all, receptionistLive: false }).includes("receptionist") && !keys(has([row("business")])).includes("receptionist"));
check("when the database cannot say, nothing is guessed", whatClientHas(unknownProducts, { liveWebsite: true, receptionist: true }) === null && keys(hasUntilKnown) === "home website shield account");
check("the receptionist's yes is the owner's own switch for that client", /settings\.ownerAllowed/.test(read("src/lib/portalHas.ts")));
check("the tabs read the list of products, not only the main plan", /readMyProducts\(\)/.test(read("src/lib/portalHas.ts")) && !/get_my_commerce_access/.test(read("src/lib/portalHas.ts")));

// ---------- every page has a home ----------
const routes = [...app.matchAll(/path === "(\/client[^"]*)"/g)].map((m) => m[1]);
const homes = (route) => portalTabs.filter((tab) => tab.href === route || tab.pages.some((page) => page.href === route) || tab.alsoHere?.some((start) => route.startsWith(start)));
const lost = routes.filter((route) => homes(route).length !== 1);
check("every /client page belongs to exactly one tab (add a new page to portalTabs.ts)", routes.length > 40 && lost.length === 0, lost.join(", "));
const hrefs = portalTabs.flatMap((tab) => [tab.href, ...tab.pages.map((page) => page.href)]);
check("every tab and every page under it is a real page", hrefs.every((href) => routes.includes(href)), hrefs.filter((href) => !routes.includes(href)).join(", "));
check("a page lights up its own tab, with or without a slash at the end", tabForPath("/client/business/reports") === "website" && tabForPath("/client/commerce/orders") === "store" && tabForPath("/client/billing/") === "account" && tabForPath("/client") === "home" && tabForPath("/client/") === "home" && tabForPath("/client/nothing") === null);
check("a page whose switch is off is not in the row", !tabsFor(has([row("business")]), {}).some((tab) => tab.pages.some((page) => page.needs)));

// ---------- phone ----------
const many = tabsFor(has([row("business"), row("commerce"), row("booking")], { receptionist: true }), all);
check("a phone shows four tabs, and the one you are on is always there", phoneTabKeys(many, "home").join(" ") === "home website store booking" && phoneTabKeys(many, "account").join(" ") === "home website store account" && phoneTabKeys(many, null).length === 4);
check("tabs that do not fit are in More, so none is lost on a phone", /restOnPhone/.test(read("src/components/PortalBar.tsx")) && /\.portal-tab-rest \{ display: none; \}/.test(read("src/styles/agency/portal.css")));

// ---------- the account page ----------
const client = (extra = {}) => clientFromRow({ business_name: "Maple", billing_status: "active", monthly_price: "100.00", created_at: "2026-10-01T00:00:00Z", ...extra });
check("the state of the plan is the real one", planStatus(client()).label === "Active" && planStatus(client({ billing_status: "not_configured" })).label === "Not started yet" && planStatus(client({ billing_status: "past_due" })).label === "Payment late" && planStatus(client({ billing_status: "frozen" })).label === "Paused" && planStatus(client({ cancelled_at: "2026-12-01T00:00:00Z" })).label === "Cancelled");
check("no price is shown when none is stored", client({ monthly_price: 0 }).monthlyPrice === null && client({ monthly_price: null }).monthlyPrice === null && client().monthlyPrice === 100);
check("no plan means no plan, never a made-up Starter", planTitle(null) === null && planIncludes(null).length === 0);
check("a website plan lists the same promises as the plans page", planIncludes({ family: "business", tier: "growth", tierName: "Growth" }) === productTiers.find((t) => t.key === "growth").features);
check("a store plan is not described with website promises", planIncludes({ family: "commerce", tier: "growth", tierName: "Growth" }).length === 0);
const lines = productLines(productsFromRows([row("business"), row("booking", "paused"), row("commerce", "active", false), row("menu", "cancelled")]).items, "business");
check("each product shows its true state", lines.map((l) => `${l.label}:${l.state}`).join() === "Website:On,Booking:Paused,Store:Not on yet" && lines[0].detail === "Your main plan" && lines[1].detail === "Added to your account");
check("the pay card shows only while a payment can be due", payCardFor(client({ billing_status: "not_configured" })).show && payCardFor(client({ billing_status: "not_configured" })).first && payCardFor(client({ billing_status: "past_due" })).show && !payCardFor(client({ billing_status: "past_due" })).first && !payCardFor(client()).show && !payCardFor(client({ billing_status: "past_due", cancelled_at: "2026-12-01T00:00:00Z" })).show);
check("no next payment is made up", nextPayment(client({ billing_status: "past_due" })).sentence === "" && nextPayment(client()).date === null && /No date/.test(nextPayment(client()).sentence) && nextPayment(client({ billing_due_at: "2027-01-01T00:00:00Z" })).date === "2027-01-01T00:00:00Z" && nextPayment(client({ billing_due_at: "2027-01-01T00:00:00Z", billing_status: "cancelled" })).date === null);
check("the website address is the connected domain, then the published one, and never a waiting domain", websiteAddress([{ domain_name: "maple.example", automation_state: "connected" }], "https://x.netlify.app").host === "maple.example" && websiteAddress([{ domain_name: "maple.example", automation_state: "requested" }], "https://x.netlify.app").host === "x.netlify.app" && websiteAddress([], null) === null && websiteAddress([], "javascript:alert(1)") === null);

const m = meter("a", "A", 12, 75);
check("a meter shows used and limit, and is unread when a number is missing", m.value === "12 of 75 used" && m.percent === 16 && meter("a", "A", null, 75) === "unread" && meter("a", "A", 5, undefined) === "unread" && meter("a", "A", 90, 75).percent === 100);
const storeHas = { ...hasUntilKnown, store: true };
const db = (data, error = null) => ({ rpc: async () => ({ data, error }) });
const good = await readUsage(db({ products_used: 3, monthly_product_limit: 20, images_used: 0, monthly_image_limit: 100, resets_at: "2027-01-01T00:00:00Z" }), storeHas);
check("a store sees its products and photos of this month, with the day it starts again", good.lines.length === 2 && good.lines[0].value === "3 of 20 used" && /January 1/.test(good.lines[0].note));
const bad = await readUsage(db(null, { message: "down" }), storeHas);
check("usage that cannot be checked says so instead of zero", bad.lines.length === 0 && bad.unread.join() === "Store,AI help");
const crash = await readUsage(db({}), storeHas, [{ label: "New", read: async () => { throw new Error("x"); } }]);
check("one broken line never takes the page down", crash.unread.join() === "New");
const phone = { rpc: async (fn) => ({ data: fn === "client_my_receptionist_usage" ? { minutes_used: 128, monthly_minute_cap: 200 } : null, error: null }) };
const minutes = await readUsage(phone, { ...hasUntilKnown, receptionist: true });
check("a client with the receptionist sees the minutes used, and nobody else does", minutes.lines.length === 1 && minutes.lines[0].value === "128 of 200 used" && (await readUsage(phone, hasUntilKnown)).lines.length === 0);
check("a client without a store has no store lines and no question to the database", (await readUsage({ rpc: async (fn) => { if (fn !== "get_my_ai_allowance") throw new Error("asked"); return { data: { on: false }, error: null }; } }, hasUntilKnown)).unread.length === 0);
const ai = (data, error = null) => readUsage(db(data, error), hasUntilKnown);
const aiLine = (await ai({ on: true, paid: true, first_month: false, used_percent: 41.6, starts_again: "2027-01-09T00:00:00Z", extra_left: false, pack_price_cents: null })).lines;
check("the plan's AI shows as a share, with the day it starts again, and never as money", aiLine.length === 1 && aiLine[0].value === "42% used" && aiLine[0].percent === 42 && /January 9/.test(aiLine[0].note) && !/[$]|cents/.test(JSON.stringify(aiLine)));
const noAi = await Promise.all([ai({ on: false }), ai({ on: true, paid: false, used_percent: 0 }), ai(null, { code: "PGRST202" })]);
check("no line for a client without an allowance or a payment, or before the database update", noAi.every((r) => r.lines.length === 0 && r.unread.length === 0));
check("an AI number that is missing is not shown as zero", (await ai({ on: true, paid: true })).unread.join() === "AI help");

const draft = read("docs/drafts/migrations/61_my_contact_details.sql");
check("the contact form and its draft database function keep the same rules", contactProblem("Ana", "") === "" && contactProblem("Ana", "(555) 010-1234") === "" && contactProblem("", "") !== "" && contactProblem("<b>", "") !== "" && contactProblem("Ana", "call me") !== "" && contactProblem("Ana", "(((((((1") !== "" && draft.includes("'^\\+?[0-9 ().-]{7,30}$'") && draft.includes("between 1 and 120"));
check("editing contact details stays off until its draft is applied", /contactEditOn = false/.test(read("src/lib/accountContact.ts")));
check("signing out forgets the tabs of this client", /forgetHas\(\)/.test(read("src/lib/signOut.ts")) && /signOutToLogin/.test(read("src/pages/ClientPortal.tsx")) && /signOutToLogin/.test(read("src/pages/ClientAccount.tsx")));
check("the page only reads: it changes nothing on its own", !/\.(insert|update|delete|upsert)\(/.test(read("src/lib/accountRead.ts") + read("src/lib/accountUsage.ts") + read("src/lib/portalHas.ts")));

if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");

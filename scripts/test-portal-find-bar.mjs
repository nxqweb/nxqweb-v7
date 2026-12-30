// Offline checks for the portal "Find anything" bar and the "Needs you" list (src/lib/needsYou.ts, src/components/PortalFindBar.tsx).
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNeedsYou } from "../src/lib/needsYou.ts";
import { countNewLeads, countNewCustomerRequests } from "../src/lib/needsYouReaders.ts";
import { numbersFromEverything } from "../src/lib/orderPages.ts";

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

ok("nothing waiting gives an empty list", () => { assert.deepEqual(buildNeedsYou({}), []); assert.deepEqual(buildNeedsYou({ newBookingRequests: 0 }), []); assert.deepEqual(buildNeedsYou({ newBookingRequests: null }), []); });
ok("one new request reads naturally and links to the booking screen", () => { const [i] = buildNeedsYou({ newBookingRequests: 1 }); assert.equal(i.label, "1 new appointment request"); assert.equal(i.href, "/client/booking"); assert.equal(i.count, 1); });
ok("several requests are plural", () => assert.equal(buildNeedsYou({ newBookingRequests: 4 })[0].label, "4 new appointment requests"));
ok("junk counts never produce an item or a crash", () => { for (const v of [-3, NaN, "abc", undefined, {}, Infinity]) assert.deepEqual(buildNeedsYou({ newBookingRequests: v }), [], String(v)); });
ok("a huge count is capped so the line stays short", () => assert.equal(buildNeedsYou({ newBookingRequests: 1e9 })[0].count, 9999));
ok("a fractional count is truncated to a whole number", () => assert.equal(buildNeedsYou({ newBookingRequests: 2.9 })[0].count, 2));

const bar = read("src/components/PortalFindBar.tsx");
const needsYou = read("src/components/PortalNeedsYou.tsx");
ok("all four signals show in the fixed order: booking, unpaid orders, leads, customer requests", () => {
  const items = buildNeedsYou({ newBookingRequests: 1, unpaidOrders: 2, newLeads: 3, newCustomerRequests: 4 });
  assert.deepEqual(items.map((i) => i.id), ["booking-requests", "unpaid-orders", "new-leads", "customer-requests"]);
  assert.deepEqual(items.map((i) => i.href), ["/client/booking", "/client/commerce/orders", "/client/business/leads", "/client/commerce/requests"]);
});
ok("the order does not depend on the counts (a bigger count never jumps the queue)", () => assert.deepEqual(buildNeedsYou({ newCustomerRequests: 50, newLeads: 40, unpaidOrders: 30, newBookingRequests: 1 }).map((i) => i.id), ["booking-requests", "unpaid-orders", "new-leads", "customer-requests"]));
ok("labels read naturally in singular and plural", () => {
  assert.equal(buildNeedsYou({ unpaidOrders: 1 })[0].label, "1 order waiting for payment");
  assert.equal(buildNeedsYou({ unpaidOrders: 5 })[0].label, "5 orders waiting for payment");
  assert.equal(buildNeedsYou({ newLeads: 1 })[0].label, "1 new lead");
  assert.equal(buildNeedsYou({ newLeads: 7 })[0].label, "7 new leads");
  assert.equal(buildNeedsYou({ newCustomerRequests: 1 })[0].label, "1 new customer request");
  assert.equal(buildNeedsYou({ newCustomerRequests: 2 })[0].label, "2 new customer requests");
});
ok("100 leads means 100 or more", () => { assert.equal(buildNeedsYou({ newLeads: 100 })[0].label, "100+ new leads"); assert.equal(buildNeedsYou({ newLeads: 99 })[0].label, "99 new leads"); });
ok("a failed or missing read (null) hides only its own line", () => assert.deepEqual(buildNeedsYou({ newBookingRequests: 2, newLeads: null, unpaidOrders: undefined, newCustomerRequests: 0 }).map((i) => i.id), ["booking-requests"]));
ok("leads: only rows still marked new are counted", () => { assert.equal(countNewLeads({ rows: [{ status: "new" }, { status: "contacted" }, { status: "new" }, { status: "won" }] }), 2); assert.equal(countNewLeads({}), 0); assert.equal(countNewLeads(null), 0); assert.equal(countNewLeads("x"), 0); assert.equal(countNewLeads({ rows: "no" }), 0); });
ok("customer requests: only new ones are counted, junk is ignored", () => { assert.equal(countNewCustomerRequests([{ status: "new" }, { status: "quoted" }, { status: "new" }, null, 5, "x"]), 2); assert.equal(countNewCustomerRequests({}), 0); assert.equal(countNewCustomerRequests(undefined), 0); });
const countUnpaidOrders = (answer) => numbersFromEverything(answer, "2026-12-28T08:00:00Z").unpaid;
ok("orders: paid, cancelled and test orders are never counted as waiting", () => {
  const orders = [
    { payment_status: "unpaid", fulfillment_status: "new", is_test: false },
    { payment_status: "paid", fulfillment_status: "new", is_test: false },
    { payment_status: "unpaid", fulfillment_status: "cancelled", is_test: false },
    { payment_status: "unpaid", fulfillment_status: "new", is_test: true },
    { payment_status: "pending", fulfillment_status: "packed", is_test: false },
  ];
  assert.equal(countUnpaidOrders({ orders }), 2);
  assert.equal(countUnpaidOrders({}), 0); assert.equal(countUnpaidOrders(null), 0); assert.equal(countUnpaidOrders({ orders: "x" }), 0);
});
ok("the readers only call functions that read, and never write", () => {
  const src = read("src/lib/needsYouReaders.ts") + read("src/lib/orderPages.ts");
  assert.deepEqual([...new Set([...src.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]))].sort(), ["current_client_leads_page", "get_my_commerce_catalog", "get_my_commerce_order_numbers", "get_my_commerce_orders", "get_my_commerce_orders_page", "get_my_commerce_store_numbers", "list_my_commerce_customer_requests"]);
  assert.ok(!/\.(insert|update|delete|upsert|from)\(/.test(src) && !/fetch\(|functions\.invoke|innerHTML/.test(src));
  const fns = ["current_client_leads_page", "get_my_commerce_orders", "list_my_commerce_customer_requests"];
  const all = fs.readdirSync(new URL("../supabase/migrations/", import.meta.url)).map((f) => read(`supabase/migrations/${f}`)).join("\n");
  for (const f of fns) assert.ok(new RegExp(`function public\\.${f}\\(`).test(all), `no migration defines ${f}`);
});
ok("the Needs you list asks for the counts once, and a failure stays quiet", () => { assert.equal((needsYou.match(/readNeedsYouCounts\(supabase\)/g) || []).length, 1); assert.match(needsYou, /if \(!supabase\) return;/); });
ok("with nothing waiting the Needs you list takes no room at all", () => assert.match(needsYou, /if \(needs\.length === 0\) return null;/));
ok("the bar and the list only read: no write, send, confirm or provider call", () => { for (const bar of [read("src/components/PortalFindBar.tsx"), needsYou]) {
  assert.ok(!/\.(insert|update|delete|upsert)\(/.test(bar));
  assert.ok(!/fetch\(|functions\.invoke|dangerouslySetInnerHTML|innerHTML|SECRET|TOKEN/i.test(bar));
  assert.ok(!/\.(confirm\w*|updateRequest|deleteRequest|saveSettings|saveService|saveHours|setPublic|ensure)\(/.test(bar), "must not call a changing gateway method");
} });
ok("the search box has a label, is a search form and announces results politely", () => {
  assert.match(bar, /<label[^>]*htmlFor="portal-find-input"/);
  assert.match(bar, /role="search"/);
  assert.match(bar, /aria-live="polite"/);
  assert.match(bar, /maxLength=\{80\}/);
});
ok("closed products stay hidden from search (Booking, Members and the store only when the client has them)", () => {
  assert.match(bar, /showsProduct\(products, "commerce"\)/);
  assert.match(bar, /showsProduct\(products, "booking"\)/);
  assert.match(bar, /showsProduct\(products, "membership"\)/);
  assert.match(bar, /booking: hasBooking, members: hasMembers/);
  assert.match(bar, /hasBooking \? \[todayQuickLink\]/);
});
ok("the booking count is only asked for when the client has Booking, and a failure stays quiet", () => {
  assert.match(needsYou, /if \(!hasBooking \|\| !ownerBookingGateway\) return;/);
  assert.match(needsYou, /showsProduct\(products, "booking"\)/);
  assert.match(needsYou, /\(\) => undefined\)/);
});
ok("each is mounted once on the portal home: what needs the client near the top, the search last and never next to the open setup form", () => {
  const page = read("src/pages/ClientPortal.tsx");
  assert.equal((page.match(/<PortalFindBar \/>/g) || []).length, 1);
  assert.equal((page.match(/<PortalNeedsYou \/>/g) || []).length, 1);
  assert.ok(page.indexOf("<PortalNeedsYou />") < page.indexOf("<ClientWebsiteSecurity />"));
  assert.ok(page.indexOf("<PortalFindBar />") > page.indexOf("<AssistantChat"));
  assert.match(page, /\{!setupIsOpen \? <PortalFindBar \/> : null\}/);
  assert.match(page, /import \{ PortalFindBar \} from "..\/components\/PortalFindBar";/);
});
ok("every link the bar can offer is a real route", () => {
  const app = read("src/App.tsx");
  const links = read("src/lib/quickLinks.ts");
  for (const href of [...links.matchAll(/href: "(\/client[^"]*)"/g)].map((m) => m[1])) assert.ok(app.includes(`"${href}"`), `route missing in App.tsx: ${href}`);
});
console.log(`portal find bar: ${n} checks passed`);

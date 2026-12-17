// Offline checks for the portal "Find anything" bar and the "Needs you" list (src/lib/needsYou.ts, src/components/PortalFindBar.tsx).
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildNeedsYou } from "../src/lib/needsYou.ts";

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
ok("the bar only reads: no write, send, confirm or provider call", () => {
  assert.ok(!/\.(insert|update|delete|upsert)\(/.test(bar));
  assert.ok(!/fetch\(|functions\.invoke|dangerouslySetInnerHTML|innerHTML|SECRET|TOKEN/i.test(bar));
  assert.ok(!/\.(confirm\w*|updateRequest|deleteRequest|saveSettings|saveService|saveHours|setPublic|ensure)\(/.test(bar), "must not call a changing gateway method");
});
ok("the search box has a label, is a search form and announces results politely", () => {
  assert.match(bar, /<label[^>]*htmlFor="portal-find-input"/);
  assert.match(bar, /role="search"/);
  assert.match(bar, /aria-live="polite"/);
  assert.match(bar, /maxLength=\{80\}/);
});
ok("closed products stay hidden from search (Booking and Members only when the client has them)", () => {
  assert.match(bar, /showsProduct\(products, "booking"\)/);
  assert.match(bar, /showsProduct\(products, "members"\)/);
  assert.match(bar, /hasBooking \? \[bookingQuickLink, todayQuickLink\]/);
});
ok("the booking count is only asked for when the client has Booking, and a failure stays quiet", () => {
  assert.match(bar, /if \(!hasBooking \|\| !ownerBookingGateway\) return;/);
  assert.match(bar, /\(\) => undefined\)/);
});
ok("it is mounted once on the portal home, above the security card", () => {
  const page = read("src/pages/ClientPortal.tsx");
  assert.equal((page.match(/<PortalFindBar \/>/g) || []).length, 1);
  assert.ok(page.indexOf("<PortalFindBar />") < page.indexOf("<ClientWebsiteSecurity />"));
  assert.match(page, /import \{ PortalFindBar \} from "..\/components\/PortalFindBar";/);
});
ok("every link the bar can offer is a real route", () => {
  const app = read("src/App.tsx");
  const links = read("src/lib/quickLinks.ts");
  for (const href of [...links.matchAll(/href: "(\/client[^"]*)"/g)].map((m) => m[1])) assert.ok(app.includes(`"${href}"`), `route missing in App.tsx: ${href}`);
});
console.log(`portal find bar: ${n} checks passed`);

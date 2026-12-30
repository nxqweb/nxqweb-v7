// Offline checks for the client portal search logic (src/lib/portalSearch.ts).
import assert from "node:assert/strict";
import { searchPortal, portalSearchPhrases } from "../src/lib/portalSearch.ts";
import { portalQuickLinks, bookingQuickLink, membersQuickLink } from "../src/lib/quickLinks.ts";

const links = [...portalQuickLinks, bookingQuickLink, membersQuickLink, { href: "/client/today", label: "Today", hint: "Your day at a glance", icon: "booking" }];
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };

ok("empty and one-letter queries return nothing", () => { assert.deepEqual(searchPortal("", links), []); assert.deepEqual(searchPortal("b", links), []); assert.deepEqual(searchPortal("   ", links), []); });
ok("exact label ranks first", () => assert.equal(searchPortal("billing", links)[0].link.href, "/client/billing"));
ok("prefix works and ignores case and punctuation", () => assert.equal(searchPortal("  FILES!! ", links)[0].link.href, "/client/files"));
ok("plain-words phrase finds booking", () => assert.equal(searchPortal("change my hours", links)[0].link.href, "/client/booking"));
ok("plain-words phrase finds privacy export", () => assert.equal(searchPortal("export my data", links)[0].link.href, "/client/security-privacy"));
ok("hint text is searched", () => assert.ok(searchPortal("uptime", links).some((r) => r.link.href === "/client/health")));
ok("nonsense returns nothing", () => assert.deepEqual(searchPortal("zzzqqq", links), []));
ok("limit is respected and results are unique", () => { const r = searchPortal("client", links, 3); assert.ok(r.length <= 3); const hrefs = searchPortal("a ", [...links, ...links], 50).map((x) => x.link.href); assert.equal(new Set(hrefs).size, hrefs.length); });
ok("only pages that are in the given list can appear (closed products stay hidden)", () => { const without = links.filter((l) => l.href !== "/client/booking"); assert.ok(!searchPortal("bookings", without).some((r) => r.link.href === "/client/booking")); });
ok("every phrase target is a real page in the portal list", () => { const hrefs = new Set(links.map((l) => l.href)); for (const p of portalSearchPhrases) assert.ok(hrefs.has(p.href), `phrase target missing: ${p.href}`); });
console.log(`portal search: ${n} checks passed`);

// Offline test: one ticket for products and appointments on a client's website (src/lib/siteTicket.ts, src/lib/useSiteTicket.ts). In a real browser: scripts/manual/site-parts-e2e.mjs.
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import * as t from "../src/lib/siteTicket.ts";
import { checkBookingRequest } from "../src/lib/bookingForm.ts";

let failures = 0;
const check = (name, ok, detail = "") => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const read = (path) => fs.readFileSync(path, "utf8");
const now = Date.parse("2027-01-04T12:00:00Z");
const time = (n, extra = {}) => ({ id: `web-0000-0000-${n}`, serviceKey: "wheel", serviceName: "Wheel class", startIso: `2027-01-0${n}T18:00:00.000Z`, timeZone: "America/Los_Angeles", staffKey: "", personName: "", ...extra });
const fill = (...days) => days.reduce((ticket, day) => t.addTime(ticket, time(day)).ticket, t.emptyTicket);

// ---- what is on it
const three = fill(8, 6, 7);
check("times stand in the order of time", three.times.map((x) => x.startIso.slice(8, 10)).join() === "06,07,08");
check("the same time twice and a fourth time are refused in plain words, and nothing is lost", /already/.test(t.addTime(three, time(7, { id: "web-another-one-1" })).problem) && /up to 3/.test(t.addTime(three, time(9)).problem) && t.addTime(three, time(9)).ticket === three);
const kept = t.keepAt(three, time(7).id);
check("the order can wait at a time on the ticket, not at an unknown one", kept.waitAt === time(7).id && t.keepAt(three, "web-unknown-0001").waitAt === "");
check("taking that time off also ends the waiting", t.removeTime(kept, time(7).id).waitAt === "" && t.removeTime(kept, time(6).id).waitAt === time(7).id);
const sent = t.markSent(kept, time(7).id, "BOOK-ABC123DEF456");
check("a request getting its code does not make a new checkout, a changed ticket does", t.ticketSignature(sent) === t.ticketSignature(kept) && t.ticketSignature(t.removeTime(sent, time(6).id)) !== t.ticketSignature(kept) && t.ticketSignature(three) !== t.ticketSignature(kept));

// ---- what the browser remembers
check("the ticket survives a reload", isDeepStrictEqual(t.restoreTicket(t.serializeTicket(sent), now), sent));
check("a time that has passed is dropped, and the waiting with it", t.restoreTicket(t.serializeTicket(kept), Date.parse("2027-01-07T18:00:00Z")).times.length === 1 && t.restoreTicket(t.serializeTicket(kept), Date.parse("2027-01-07T18:00:00Z")).waitAt === "");
const odd = [null, "", "{", "[]", "5", '{"times":5}', JSON.stringify({ times: [null, 3, {}, time(6, { id: "x" }), time(6, { serviceKey: "../x" }), time(6, { timeZone: "Mars/Base" }), time(6, { startIso: "soon" }), time(6, { serviceName: "" }), time(6, { staffKey: "a b" })] })];
check("anything odd in the browser's memory is an empty ticket, never an error", odd.every((raw) => t.restoreTicket(raw, now).times.length === 0));
check("no name, email or phone is ever remembered with it", isDeepStrictEqual(Object.keys(t.restoreTicket(JSON.stringify({ times: [{ ...time(6), name: "Sam", email: "sam@example.com", phone: "5550102020" }] }), now).times[0]).sort(), ["code", "id", "personName", "serviceKey", "serviceName", "staffKey", "startIso", "timeZone"]));

// ---- what the business reads
const order = t.orderNote(sent, true, "Gift wrap please");
check("the order's note starts with the appointment it waits at and its code, then the others, then the shopper's words", /^KEEP FOR THE APPOINTMENT: Wheel class, Thu, Jan 7, 10:00 AM \(BOOK-ABC123DEF456\)\nAlso asked for: Wheel class, Wed, Jan 6, 10:00 AM; .*\nGift wrap please$/.test(order), order);
check("not waiting: no such promise. No times: the note is untouched", !/KEEP/.test(t.orderNote(sent, false, "")) && t.orderNote(t.emptyTicket, false, " as typed ") === " as typed ");
check("the note always fits the order", t.orderNote(sent, true, "x".repeat(2000)).length === 2000);
const lines = [{ name: "Mug <b>\u202e", quantity: 2 }, { name: "Bowl", quantity: 1 }];
const request = t.requestNote(sent, sent.times[1], true, lines, "First time here");
check("the request names the products, cleaned, and who waits where", request === "Wants to pick up their shop order at this appointment: 2 x Mug b, 1 x Bowl\nFirst time here" || /^Wants to pick up their shop order at this appointment: 2 x Mug .*1 x Bowl\nFirst time here$/.test(request), request);
check("the other times only say they belong to an order, and without products there is nothing to say", /^On the same ticket as a shop order/.test(t.requestNote(sent, sent.times[0], true, lines, "")) && t.requestNote(sent, sent.times[0], false, [], "Hi") === "Hi");
const long = t.requestNote(sent, sent.times[1], true, Array.from({ length: 60 }, (_, i) => ({ name: `A product with a long name ${i}`, quantity: 1 })), "y".repeat(400));
check("a long order never makes the request too long, and the visitor's own words stay whole", long.length <= 1000 && long.endsWith("y".repeat(400)));
check("what is sent passes the booking form's own checks", [request, long].every((notes) => Object.keys(checkBookingRequest({ serviceKey: "wheel", startIso: time(6).startIso, name: "Sam", email: "sam@example.com", phone: "", notes })).length === 0));
check("the date is the business's day, not the visitor's", t.dateStub(time(7, { startIso: "2027-01-08T03:00:00.000Z" })).day === "7");

// ---- how it is wired
const hook = read("src/lib/useSiteTicket.ts"), shop = read("src/pages/PublicCommerceStorefront.tsx"), route = read("src/pages/PublicBookingRoute.tsx");
check("only a client's website with a shop and a booking page has a ticket", /site\?\.shop && site\.book \? site\.shop : ""/.test(hook) && /ticket\.on && shopOpen \?/.test(route));
check("the times are asked for before the order is made, and a refusal stops it", shop.indexOf("const asked = await askForTimes(cart);\n    if (!asked.ok) { setBusy(false); return; }") > 0 && shop.indexOf("await card.pay(") > shop.indexOf("if (!asked.ok) { setBusy(false); return; }"));
check("each time has its own repeat-safe key, and a time with a code is never sent again", /idempotencyKey: time\.id/.test(hook) && /filter\(\(item\) => !item\.code\)/.test(hook));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll ticket checks passed (offline).");
process.exit(failures ? 1 : 0);

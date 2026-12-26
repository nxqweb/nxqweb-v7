// Offline test: the "Today" page for a business with Booking (src/lib/bookingToday.ts, src/pages/ClientBookingToday.tsx, route /client/today).
// It is read-only: it lists today's confirmed appointments and the requests still waiting, and sends the owner to /client/booking to answer.
import fs from "node:fs";
import { buildTodayView, phoneHref } from "../src/lib/bookingToday.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (f) => fs.readFileSync(f, "utf8");

const tz = "America/Los_Angeles";
const at = (iso) => Date.parse(iso);
const now = at("2026-12-16T18:00:00Z"); // 10:00 AM in Los Angeles on 2026-12-16
const req = (id, over = {}) => ({ id, requestCode: `BOOK-${id}`, status: "requested", serviceName: "Test haircut", requestedStartAt: "2026-12-17T18:00:00Z", timezone: tz, contactName: `Name ${id}`, contactEmail: `${id}@example.com`, contactPhone: "", notes: "", ownerNote: "", createdAt: "2026-12-15T00:00:00Z", ...over });
const appt = (id, startIso, endIso, requestId = null) => ({ id, requestId, startsAtMs: at(startIso), endsAtMs: at(endIso) });

check("a phone number becomes a call link, anything odd does not", phoneHref("(555) 010-2030") === "tel:5550102030" && phoneHref("+1 555 010 2030") === "tel:+15550102030" && phoneHref("javascript:alert(1)") === "" && phoneHref("555") === "" && phoneHref("") === "" && phoneHref("12345678<script>") === "");

const appointments = [
  appt("late-yesterday", "2026-12-16T06:30:00Z", "2026-12-16T07:30:00Z"), // 10:30 PM Dec 15 in LA (yesterday)
  appt("c", "2026-12-16T22:00:00Z", "2026-12-16T23:00:00Z", "r3"), // 2 PM today
  appt("a", "2026-12-16T17:00:00Z", "2026-12-16T18:00:00Z", "r1"), // 9 AM today (ended at now)
  appt("b", "2026-12-16T19:00:00Z", "2026-12-16T20:00:00Z", "r2"), // 11 AM today
  appt("tomorrow", "2026-12-17T17:00:00Z", "2026-12-17T18:00:00Z"),
  appt("late-tonight", "2026-12-17T07:30:00Z", "2026-12-17T08:30:00Z"), // 11:30 PM Dec 16 in LA (today)
];
const requests = [
  req("r1", { contactPhone: "555 010 2030", contactEmail: "" }), req("r2"), req("r3", { serviceName: "" }),
  req("w1", { requestedStartAt: "2026-12-18T17:00:00Z" }),
  req("w2", { requestedStartAt: "2026-12-17T17:00:00Z", status: "needs_review", contactPhone: "5550109999", contactEmail: "" }),
  req("old", { requestedStartAt: "2026-12-10T17:00:00Z" }),
  req("declined", { status: "declined" }), req("cancelled", { status: "cancelled" }), req("bad-date", { requestedStartAt: "not a date" }),
];
// a request that already has a confirmed appointment (even one weeks away) is not waiting for an answer
const farAppointments = [...appointments, appt("far", "2027-01-20T18:00:00Z", "2027-01-20T19:00:00Z", "w1")];
const view = buildTodayView(farAppointments, requests, tz, now);

check("the day label is the business's local day", view.dayLabel === "Wednesday, December 16", view.dayLabel);
check("only today's appointments in the business time zone (late last night and tomorrow are out, 11:30 PM tonight is in)", JSON.stringify(view.appointments.map((a) => a.id)) === JSON.stringify(["a", "b", "c", "late-tonight"]), view.appointments.map((a) => a.id).join(","));
check("appointments join their request for name, service and contact", view.appointments[0].name === "Name r1" && view.appointments[0].serviceName === "Test haircut" && view.appointments[0].contact === "555 010 2030" && view.appointments[0].phoneHref === "tel:5550102030" && view.appointments[1].contact === "r2@example.com" && view.appointments[1].phoneHref === "");
check("an appointment without a known request still shows as a customer", view.appointments[3].name === "A customer" && view.appointments[3].contact === "");
check("the next appointment skips the one that already ended", view.nextUpId === "b", String(view.nextUpId));
check("waiting requests are only new or in progress, in the future, soonest first, and not already confirmed (r1 to r3 and w1 have appointments; declined, cancelled, old and bad dates are out)", JSON.stringify(view.waiting.map((r) => r.id)) === JSON.stringify(["w2"]), view.waiting.map((r) => r.id).join(","));
check("no waiting request is declined, cancelled, old or invalid", !view.waiting.some((r) => ["declined", "cancelled", "old", "bad-date"].includes(r.id)));
check("waiting requests are sorted soonest first", view.waiting.every((r, i, all) => i === 0 || all[i - 1].startMs <= r.startMs));
check("an empty day gives empty lists and no next appointment", (() => { const v = buildTodayView([], [], tz, now); return v.appointments.length === 0 && v.waiting.length === 0 && v.nextUpId === null; })());

const page = read("src/pages/ClientBookingToday.tsx");
check("the page loads the next 90 days of appointments so far-off confirmations are recognised", /91 \* 86400000/.test(read("src/pages/ClientBookingToday.tsx")));
check("the page is read-only: it never confirms, cancels, deletes or updates anything", !/confirmRequest|cancelAppointment|updateRequest|deleteRequest|saveSettings|setPublic|\.rpc\(|\.from\(/.test(page));
check("the page has a main landmark and no raw HTML", /<main/.test(page) && !/dangerouslySetInnerHTML|innerHTML/.test(page));
check("the page refreshes by itself every minute and clears its timer", /setInterval\(/.test(page) && /60000/.test(page) && /clearInterval/.test(page));
check("a business without the Booking product gets a plain message", /Booking is not part of your plan yet/.test(page) && /!setup\.available/.test(page));
check("a signed-out visitor goes to the login page and nothing is read while the switch is off", /\/portal\/login/.test(page) && /ownerBookingGateway/.test(page) && /state === "closed"/.test(page));
check("customers are not messaged and the owner is sent to the booking screen to answer", /customers are not messaged/i.test(page) && /href="\/client\/booking"/.test(page));
const app = read("src/App.tsx");
check("the route /client/today shows this page", /path === "\/client\/today"\) return <ClientBookingTodayRoute \/>/.test(app) && /import\("\.\/pages\/ClientBookingToday"\), "ClientBookingTodayRoute"/.test(app));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll booking Today page checks passed (offline).");

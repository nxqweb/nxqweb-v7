// Offline test for the booking fixes: a page that did not load says so, the owner sees which person was asked for, names survive the list filter,
// services can be edited, the notice time reads in hours or days, and a day can have a break.
import fs from "node:fs";
import { MAX_NOTICE_MINUTES, noticeMinutes, noticeParts } from "../src/lib/bookingNotice.ts";
import { defaultDay, draftToHours, hoursProblem, hoursToDraft, splitForBreak } from "../src/lib/bookingHours.ts";
import { requestRowsFromRows } from "../src/lib/bookingGateway.ts";

let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check("notice time reads in the largest unit that fits", same(noticeParts(2880), { amount: "2", unit: "days" }) && same(noticeParts(120), { amount: "2", unit: "hours" }) && same(noticeParts(90), { amount: "90", unit: "minutes" }) && same(noticeParts(0), { amount: "0", unit: "hours" }));
check("every notice time saves back to the same minutes", [0, 5, 60, 90, 120, 1440, 2880, MAX_NOTICE_MINUTES].every((m) => { const p = noticeParts(m); return noticeMinutes(p.amount, p.unit) === m; }));
check("half hours work, and empty, negative, too long or odd values are refused", noticeMinutes("1.5", "hours") === 90 && ["", " ", "-1", "abc", "0.01"].every((v) => noticeMinutes(v, "hours") === null) && noticeMinutes("31", "days") === null);

const open = (start, end) => ({ ...defaultDay, open: true, start, end });
check("a normal day gets a noon break", same(splitForBreak(open("09:00", "17:00")), { first: open("09:00", "12:00"), second: { start: "13:00", end: "17:00" } }));
check("a day that is not open at noon gets its break in the middle, and a short or closed day gets none", same(splitForBreak(open("14:00", "20:00")), { first: open("14:00", "16:30"), second: { start: "17:30", end: "20:00" } }) && splitForBreak(open("09:00", "10:30")) === null && splitForBreak({ ...open("09:00", "17:00"), open: false }) === null);
const week = Array.from({ length: 7 }, (_, i) => (i === 1 ? open("09:00", "12:00") : { ...defaultDay, open: false }));
const extras = [{ weekday: 1, start: "13:00", end: "17:00" }];
check("a day with a break saves, loads back the same and passes the hours check", hoursProblem(week, extras) === "" && same(hoursToDraft(draftToHours(week, extras)).extras, extras));
check("times that overlap, run backwards or miss the 5-minute mark are refused by day name", hoursProblem(week, [{ weekday: 1, start: "11:00", end: "17:00" }]).startsWith("Monday") && hoursProblem(week, [{ weekday: 1, start: "17:00", end: "13:00" }]).startsWith("Monday") && hoursProblem(week, [{ weekday: 1, start: "13:02", end: "17:00" }]).startsWith("Monday"));
check("a break left on a closed day is ignored, as it is when saving", hoursProblem(week, [{ weekday: 2, start: "17:00", end: "13:00" }]) === "");

const row = { id: "11111111-1111-4111-8111-111111111111", service_name: "Cut", contact_name: "Sam", requested_start_at: "2026-12-28T18:00:00Z", timezone: "America/Los_Angeles", status: "requested", created_at: "2026-12-23T18:00:00Z" };
const [named] = requestRowsFromRows([{ ...row, staff_name: "Alex" }]); const [plain] = requestRowsFromRows([row]);
check("a request carries the person the customer picked, and nothing when there is none", named?.staffName === "Alex" && plain && !("staffName" in plain));

const owner = fs.readFileSync("src/pages/ClientBooking.tsx", "utf8"); const shopper = fs.readFileSync("src/pages/PublicBooking.tsx", "utf8");
check("the booking page says a failed load is a failed load, with a way to try again", /catch \{ if \(alive\) setState\("failed"\); \}/.test(shopper) && /data-testid="booking-load-failed"/.test(shopper) && /\[gateway, slug, loadTry\]/.test(shopper));
check("appointments take the name from every request seen, not from the filtered list", /const known = people\[/.test(owner) && !/requests\.find\(\(r\) => r\.id === appointment\.requestId\)/.test(owner));
check("cancelling an appointment names the time as well as the person", /Cancel the confirmed appointment for \$\{who\} on \$\{formatSlot/.test(owner));
check("a deleted request also leaves the page's memory", /deleteRequest\(row\.id\); setPeople\(/.test(owner));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll booking name and break checks passed (offline).");
process.exit(failures ? 1 : 0);

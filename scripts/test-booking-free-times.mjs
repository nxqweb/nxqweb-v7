// Public booking page: hide times already taken by a confirmed appointment (src/lib/bookingFree.ts, migration 309). Offline: no database.
import fs from "node:fs";
import { FREE_TIMES_MAX_CALLS, createFreeTimesFetcher, freeTimeWindows, keepFreeSlots, parseFreeStarts } from "../src/lib/bookingFree.ts";

let failures = 0;
function check(name, ok) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; }
const read = (p) => fs.readFileSync(p, "utf8");
const keys = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10));

const w14 = freeTimeWindows(keys("2026-12-14", 14));
check("14 days fit one call", w14.length === 1 && w14[0].from === "2026-12-14" && w14[0].to === "2026-12-27");
const w15 = freeTimeWindows(keys("2026-12-14", 15));
check("15 days need two calls, none longer than 14 days", w15.length === 2 && w15[1].from === "2026-12-28");
check("every window is at most 14 days (the database refuses more) and together they cover every day", [10, 28, 56, 70].every((n) => {
  const days = keys("2026-12-14", n); const ws = freeTimeWindows(days);
  return ws.length > 0 && ws.every((w) => (Date.parse(w.to) - Date.parse(w.from)) / 86400000 <= 13) && days.every((d) => ws.some((w) => d >= w.from && d <= w.to));
}));
check("gaps between days do not stretch a window", (() => { const ws = freeTimeWindows(["2026-12-14", "2026-12-15", "2027-02-01"]); return ws.length === 2 && ws[1].from === "2027-02-01" && ws[1].to === "2027-02-01"; })());
check("no days gives no calls, and too many calls gives none (the page then hides nothing)", freeTimeWindows([]).length === 0 && freeTimeWindows(keys("2026-12-14", 14 * (FREE_TIMES_MAX_CALLS + 1))).length === 0);

const days = [{ dateKey: "2026-12-14", label: "Mon", slots: [{ startIso: "2026-12-14T17:00:00.000Z", label: "9:00" }, { startIso: "2026-12-14T17:30:00.000Z", label: "9:30" }] }, { dateKey: "2026-12-15", label: "Tue", slots: [{ startIso: "2026-12-15T17:00:00.000Z", label: "9:00" }] }];
const free = new Set([Date.parse("2026-12-14T17:30:00+00:00")]);
const kept = keepFreeSlots(days, free);
check("only listed times stay, whatever the timestamp text looks like, and empty days disappear", kept.length === 1 && kept[0].slots.length === 1 && kept[0].slots[0].label === "9:30");
check("an empty server list hides every time (the business has no free time)", keepFreeSlots(days, new Set()).length === 0);
check("rows from the database become instants; junk rows are dropped", JSON.stringify(parseFreeStarts([{ slot_start: "2026-12-14T17:30:00+00:00", slot_end: "x" }, { slot_start: "nope" }, null, 5])) === JSON.stringify([Date.parse("2026-12-14T17:30:00+00:00")]) && parseFreeStarts(null).length === 0);

// The call names and arguments are exactly migration 309's.
const sql = read("supabase/migrations/309_booking_public_free_times.sql");
const signature = sql.match(/function public\.get_public_booking_slots\(([^)]*)\)/)?.[1] ?? "";
let seen = null;
const fake = { rpc: async (name, args) => { seen = { name, args }; return { data: [{ slot_start: "2026-12-14T17:30:00+00:00", slot_end: "2026-12-14T18:00:00+00:00" }], error: null }; } };
const starts = await createFreeTimesFetcher(fake)("ace", "cut", "2026-12-14", "2026-12-20");
check("the gateway calls get_public_booking_slots with the function's own argument names", seen?.name === "get_public_booking_slots" && Object.keys(seen.args).length === 4 && Object.keys(seen.args).every((k) => signature.includes(`${k} `)) && starts.length === 1);
check("the function is read-only and open to visitors, and returns no names or ids", /grant execute on function public\.get_public_booking_slots\([^)]*\) to [^;]*anon/.test(sql) && /returns table \(slot_start timestamptz, slot_end timestamptz\)/.test(sql));
const failing = createFreeTimesFetcher({ rpc: async () => ({ data: null, error: { message: "boom" } }) });
check("a server error is thrown (the page then hides nothing)", await failing("a", "b", "2026-12-14", "2026-12-15").then(() => false, () => true));
const gwText = read("src/lib/bookingSupabaseGateway.ts");
check("with the switch off the public gateway has no free-times method at all", /\.\.\.\(options\.freeTimes \? \{ freeTimes: createFreeTimesFetcher\(client\) \} : \{\}\)/.test(gwText) && /createPublicBookingGateway\(supabase, \{ freeTimes: publicFreeTimesOn \}\)/.test(read("src/lib/bookingConfig.ts")));
check("the switch is ON because 309 is applied on staging", /export const publicFreeTimesOn = true;/.test(read("src/lib/bookingConfig.ts")));

const page = read("src/pages/PublicBooking.tsx");
check("the page filters only when a server list exists, clears a picked time that turns out taken, and still sends a request (not a booking)", /freeSet \? keepFreeSlots\(allDays, freeSet\) : allDays/.test(page)
  && /setFreeSet\(null\)/.test(page) && /setStartIso\(""\)/.test(page) && /This is a request, not a confirmed appointment/.test(page));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll booking free-times checks passed.");

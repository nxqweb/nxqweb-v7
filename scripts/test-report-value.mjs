// The "what your website brought in" part of the monthly report: calls, bookings, sales and won customers. Offline: a small pretend database answers the
// same filters the real one does, so a missing filter (test orders, another client, the wrong month) changes a number and turns a check red.
import fs from "node:fs";
import { readReportValue, savedCallTaps, sumOrders } from "../supabase/functions/_shared/report-value.ts";
import { reportWindow } from "../supabase/functions/_shared/report-insights.mjs";
import { buildValueView, parseCustomerValue, readCustomerValue } from "../src/lib/reportValue.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- pretend database
const pick = (row, column) => column.includes("->>") ? row[column.split("->>")[0]]?.[column.split("->>")[1]] : row[column];
function matches(row, clause) { // the three shapes used inside .or(...)
  let m;
  if ((m = /^(\w+)\.is\.null$/.exec(clause))) return row[m[1]] == null;
  if ((m = /^(\w+)\.eq\.(.+)$/.exec(clause))) return row[m[1]] === m[2];
  if ((m = /^(\w+)\.not\.in\.\((.+)\)$/.exec(clause))) return row[m[1]] != null && !m[2].split(",").includes(row[m[1]]);
  throw new Error(`unknown or() clause ${clause}`);
}
function fakeDb(tables, { failOn } = {}) {
  const asked = [];
  return {
    asked,
    from: (table) => ({
      select: (columns, options = {}) => {
        asked.push({ table, columns });
        const paths = columns.split(",").filter((c) => c.includes(":")).map((c) => { const [name, path] = c.split(":"); return [name, path.split(/->>?/)]; }); // "refunded:metadata->card_payment->>refunded"
        let rows = (tables[table] || []).map((r) => ({ ...r, ...Object.fromEntries(paths.map(([name, steps]) => { const value = steps.reduce((at, step) => at?.[step], r); return [name, value == null ? null : String(value)]; })) }));
        const q = {
          eq: (c, v) => { rows = rows.filter((r) => pick(r, c) === v); return q; },
          in: (c, v) => { rows = rows.filter((r) => v.includes(pick(r, c))); return q; },
          or: (f) => { const parts = f.match(/[^,(]+(?:\([^)]*\))?/g); rows = rows.filter((r) => parts.some((p) => matches(r, p))); return q; },
          gte: (c, v) => { rows = rows.filter((r) => r[c] != null && Date.parse(r[c]) >= Date.parse(v)); return q; },
          lt: (c, v) => { rows = rows.filter((r) => r[c] != null && Date.parse(r[c]) < Date.parse(v)); return q; },
          order: (c) => { rows.sort((a, b) => (a[c] < b[c] ? -1 : 1)); return q; },
          range: (a, b) => { rows = rows.slice(a, b + 1); return q; },
          limit: (n) => { rows = rows.slice(0, n); return q; },
          then: (ok, bad) => Promise.resolve(failOn === table ? { error: { message: "down" } } : options.head ? { count: rows.length, data: null } : { data: rows }).then(ok, bad),
        };
        return q;
      },
    }),
  };
}

const NOV = "2026-11-10T12:00:00Z", OCT = "2026-10-10T12:00:00Z", DEC = "2026-12-01T00:00:00Z";
const mine = { client_id: "c1", project_id: "p1" };
const other = { client_id: "c2", project_id: "p2" };
let n = 0;
const id = () => `id${String(n += 1).padStart(6, "0")}`;
const order = (extra = {}) => ({ id: id(), storefront_id: "s1", payment_status: "paid", is_test: false, paid_at: NOV, grand_total: "10.10", currency_code: "USD", ...extra });
const tables = () => ({
  receptionist_numbers: [{ id: "n1", ...mine }],
  booking_workspaces: [{ id: "w1", ...mine }],
  commerce_storefronts: [{ id: "s1", ...mine }, { id: "s2", ...other }],
  receptionist_calls: [
    { ...mine, status: "finished", outcome: "lead_created", started_at: NOV }, { ...mine, status: "finished", outcome: null, started_at: NOV },
    { ...mine, status: "finished", outcome: "no_answer", started_at: NOV }, { ...mine, status: "blocked", outcome: null, started_at: NOV },
    { ...mine, status: "finished", outcome: "handed_off", started_at: OCT }, { ...other, status: "finished", outcome: "handed_off", started_at: NOV },
  ],
  booking_appointment_requests: [
    { ...mine, status: "confirmed", created_at: NOV }, { ...mine, project_id: null, status: "requested", created_at: NOV }, { ...mine, status: "no_show", created_at: NOV },
    { ...mine, status: "declined", created_at: NOV }, { ...mine, status: "cancelled", created_at: NOV }, { ...mine, status: "completed", created_at: OCT },
    { ...mine, project_id: "p9", status: "confirmed", created_at: NOV }, { ...other, status: "confirmed", created_at: NOV }, { ...mine, status: "confirmed", created_at: DEC },
  ],
  commerce_orders: [
    order(), order({ grand_total: "20.20" }), order({ is_test: true }), order({ payment_status: "pending", paid_at: null }), order({ payment_status: "refunded" }),
    order({ payment_status: "partially_refunded" }), order({ payment_status: "partially_refunded", grand_total: "24.00", metadata: { card_payment: { refunded: 5.1 } } }), order({ storefront_id: "s2" }), order({ paid_at: OCT, grand_total: "5" }), order({ paid_at: DEC }),
  ],
  client_leads: [{ ...mine, status: "won", converted_at: NOV }, { ...mine, status: "new", converted_at: null }, { ...mine, status: "won", converted_at: OCT }, { ...other, status: "won", converted_at: NOV }],
  website_analytics_events: [
    { ...mine, event_type: "click", metadata: { destination_kind: "call" }, occurred_at: NOV }, { ...mine, event_type: "click", metadata: { destination_kind: "link" }, occurred_at: NOV },
    { ...other, event_type: "click", metadata: { destination_kind: "call" }, occurred_at: NOV },
  ],
});
const input = { clientId: "c1", projectId: "p1", window: reportWindow("2026-11-01"), tracking: true, prevCallTaps: 4 };

const db = fakeDb(tables());
const v = await readReportValue(db, input);
check("answered calls only: no missed, blocked, other-client or other-month calls", same(v.calls, { answered: 2, prev_answered: 1 }), JSON.stringify(v.calls));
check("bookings leave out declined and cancelled requests, other projects, other clients and other months", same(v.bookings, { requested: 3, prev_requested: 1, confirmed: 1, waiting: 1 }), JSON.stringify(v.bookings));
check("sales count this store's real paid orders in the month, to the cent, minus a stored part refund; one without its amount stays out", same(v.sales, { orders: 3, prev_orders: 1, totals: [{ currency: "USD", cents: 4920 }], prev_totals: [{ currency: "USD", cents: 500 }] }), JSON.stringify(v.sales));
check("won customers are counted by the day they were won", same(v.won, { count: 1, prev: 1 }), JSON.stringify(v.won));
check("only taps on phone links are counted, next to the number saved last month", same(v.call_taps, { count: 1, prev: 4 }), JSON.stringify(v.call_taps));
check("only counts and order totals are read, never customer details", db.asked.every(({ columns }) => ["id", "id,grand_total,currency_code,payment_status,refunded:metadata->card_payment->>refunded"].includes(columns)), JSON.stringify(db.asked));

const bare = await readReportValue(fakeDb({}), { ...input, tracking: false });
check("a product the client does not use is null, not zero", bare.calls === null && bare.bookings === null && bare.sales === null && bare.call_taps === null && bare.won.count === 0);
const empty = await readReportValue(fakeDb({ booking_workspaces: [{ id: "w1", ...mine }], commerce_storefronts: [{ id: "s1", ...mine }] }), input);
check("a product in use with nothing in it is a real zero", same(empty.bookings, { requested: 0, prev_requested: 0, confirmed: 0, waiting: 0 }) && same(empty.sales, { orders: 0, prev_orders: 0, totals: [], prev_totals: [] }));
for (const table of ["receptionist_numbers", "booking_workspaces", "commerce_storefronts", "receptionist_calls", "booking_appointment_requests", "commerce_orders", "client_leads", "website_analytics_events"]) {
  const threw = await readReportValue(fakeDb(tables(), { failOn: table }), input).then(() => false, () => true);
  check(`a failed read of ${table} is an error, never a zero`, threw);
}
const busy = await readReportValue(fakeDb({ commerce_storefronts: [{ id: "s1", ...mine }], commerce_orders: Array.from({ length: 2500 }, () => order({ grand_total: "0.10" })) }), input);
check("a busy store is added up past the 1,000-row page limit without rounding drift", busy.sales.orders === 2500 && busy.sales.totals[0].cents === 25000, JSON.stringify(busy.sales));
check("currencies are kept apart and junk amounts are dropped", same(sumOrders([{ grand_total: 5, currency_code: "usd" }, { grand_total: "7", currency_code: "EUR" }, { grand_total: -3, currency_code: "USD" }, { grand_total: "x", currency_code: "USD" }, { grand_total: 1, currency_code: null }]), [{ currency: "EUR", cents: 700 }, { currency: "USD", cents: 500 }]) && same(sumOrders(null), []));
check("last month's saved tap count is read safely", savedCallTaps({ value: { call_taps: { count: 6 } } }) === 6 && [null, undefined, {}, { value: null }, { value: { call_taps: null } }, { value: { call_taps: { count: "6" } } }].every((s) => savedCallTaps(s) === null));

// ---- what the client sees
const perf = (extra = {}) => ({ generated_from_real_data: true, tracking: true, page_views: 120, prev_page_views: 90, leads: 3, prev_leads: 3, urgent_leads: 1, value: v, ...extra });
const tile = (view, key) => view.tiles.find((t) => t.key === key);
const full = buildValueView(perf(), "November 2026");
check("sales lead the headline, with the real amount", full.headline === "Your website brought in $49.20 in November 2026.", full.headline);
check("tiles show each number with the month before", tile(full, "sales").value === "$49.20" && tile(full, "sales").change === "Up from $5.00 the month before" && tile(full, "bookings").value === "3" && tile(full, "bookings").change === "Up from 1 the month before" && tile(full, "calls").value === "2" && tile(full, "inquiries").change === "Same as the month before" && tile(full, "views").change === "Up from 90 the month before");
check("down is said plainly too", tile(buildValueView(perf({ page_views: 50 }), "x"), "views").change === "Down from 90 the month before");
check("a missing earlier month gets no comparison", tile(buildValueView(perf({ prev_page_views: null, prev_leads: null }), "x"), "views").change === null);
const headlineOf = (value, extra = {}) => buildValueView(perf({ value, ...extra }), "May 2026").headline;
const none = { calls: null, call_taps: null, bookings: null, sales: null, won: { count: 0, prev: 0 } };
check("without sales the headline uses the best real result, then says a quiet month was quiet", headlineOf({ ...none, bookings: { requested: 1 } }) === "Your website brought you 1 booking request in May 2026." && /answered 12 calls/.test(headlineOf({ ...none, calls: { answered: 12 } })) && /won 2 new customers/.test(headlineOf({ ...none, won: { count: 2 } })) && /brought you 3 inquiries/.test(headlineOf(none)) && /viewed 120 times/.test(headlineOf(none, { leads: 0 })) && headlineOf(none, { leads: 0, page_views: 0 }) === "May 2026 was a quiet month.");
check("products not in use get no tile, and page views need tracking", same(buildValueView(perf({ value: none, tracking: false }), "x").tiles.map((t) => t.key), ["inquiries"]));
check("zero phone taps are hidden (older websites cannot count them)", !tile(buildValueView(perf({ value: { ...none, call_taps: { count: 0, prev: null } } }), "x"), "taps"));
check("two currencies are listed, never added or compared", (() => { const t = tile(buildValueView(perf({ value: { ...none, sales: { orders: 2, totals: [{ currency: "USD", cents: 1000 }, { currency: "EUR", cents: 500 }], prev_totals: [{ currency: "USD", cents: 1 }] } } }), "x"), "sales"); return t.value === "$10.00 + €5.00" && t.change === null; })());
check("unreadable numbers are said to be unreadable; older reports without them are not", buildValueView(perf({ value: null }), "x").unreadable === true && buildValueView(perf({ value: undefined }), "x").unreadable === false);
check("junk or unmarked summaries show nothing and never crash", [null, undefined, "x", [], {}, { page_views: 5 }, { generated_from_real_data: true }].every((p) => buildValueView(p, "x") === null) && buildValueView(perf({ value: { calls: "x", bookings: [], sales: { orders: -1, totals: "x" }, won: 4 } }), "x").tiles.map((t) => t.key).join() === "inquiries,views");

// ---- the estimate from "what is one job or customer worth?" (draft 39)
const service = { ...none, bookings: { requested: 5, confirmed: 4 }, won: { count: 6, prev: 1 } };
const est = (value, cents) => buildValueView(perf({ value }), "May 2026", cents);
check("the estimate uses the bigger of confirmed bookings and inquiries marked won, never the two added", est(service, 20000).estimate.amount === "$1,200" && /^6 new customers × \$200, the amount you typed\.$/.test(est(service, 20000).estimate.how) && est({ ...service, won: { count: 2 } }, 20000).estimate.how.startsWith("4 confirmed bookings ×"));
check("an estimate headline says about; a real sales headline is never replaced by an estimate", est(service, 20000).headline === "Your website brought in about $1,200 of work in May 2026." && est({ ...service, sales: { orders: 1, totals: [{ currency: "USD", cents: 5000 }], prev_totals: [] } }, 20000).headline === "Your website brought in $50.00 in May 2026.");
check("no number typed, or no new customers, means no estimate", est(service, null).estimate === null && est(none, 20000).estimate === null && buildValueView(perf({ value: null }), "x", 20000).estimate === null);
check("typed amounts are read as cents", [["200", 20000], ["$1,250.50", 125050], [" 99.9 ", 9990], ["1", 100], ["100000", 10000000], ["100,000", 10000000], ["", null], ["  ", null]].every(([t, c]) => parseCustomerValue(t) === c));
check("anything else is refused before saving", ["0", "0.99", "-5", "100000.01", "1e5", "abc", "1.234", "1,2", "12,34", "200 dollars", "€200"].every((t) => parseCustomerValue(t) === undefined));
check("a saved number outside the allowed range or of the wrong type is ignored", readCustomerValue({ customer_value_cents: 20000 }) === 20000 && [null, {}, { customer_value_cents: "20000" }, { customer_value_cents: 5 }, { customer_value_cents: 1.5 }].every((d) => readCustomerValue(d) === null));

// ---- wiring
const worker = fs.readFileSync("supabase/functions/run-website-maintenance/index.ts", "utf8");
const page = fs.readFileSync("src/pages/ClientBusinessReports.tsx", "utf8");
const keepsEarlier = (w) => /catch \(error\) \{\s*console\.error\("Monthly report value section skipped:"[^\n]*\n\s*value = \(\(savedSummary\(reportMonth\)[^\n]*\?\? null;/.test(w);
check("the worker saves the value part, and a failed read keeps an earlier copy or says null", worker.includes("await readReportValue(admin as unknown as ValueDb, {") && worker.includes("{ ...performanceSummary, value }") && keepsEarlier(worker));
check("control: turning a failed read into an empty result is noticed", !keepsEarlier(worker.replace("?? null;\n    }\n  }", "?? {};\n    }\n  }")));
check("the page shows the headline, the tiles and the overlap note", page.includes('data-testid="report-value"') && page.includes("value.headline") && page.includes("value.tiles.map") && page.includes("value.unreadable") && /more than one box/.test(page));
for (const version of ["v1", "v2"]) {
  const script = fs.readFileSync(`templates/business-${version}/analytics.js`, "utf8");
  check(`template ${version} marks a tap on a phone link as "call" and never sends the number`, script.includes('target.protocol === "tel:" ? "call" : "link"') && !/target\.href|getAttribute\("href"\)/.test(script));
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll report value checks passed.");
process.exit(failures ? 1 : 0);

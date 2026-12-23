// The "what your website brought in" part of the monthly report: calls, bookings, sales and won customers for one month next to the month before.
// Counts and order totals only: no names, phone numbers, emails, order numbers or call summaries are ever read here.
// Honesty rules:
//  - A product the client does not use is null ("not part of your plan"), never 0.
//  - Sales are orders paid by card or confirmed as paid by the business. Test orders, unpaid and refunded orders are left out. A
//    part-refunded order counts minus the refund when the refunded amount is stored (card orders); without that amount it is left out, so the month is
//    never overstated.
//  - Any failed read throws, so the worker can say "could not be read" instead of reporting zero.
//  - The numbers overlap on purpose (a phone call can also become a booking), so nothing here adds different kinds together.
// No network of its own: the database client is passed in, so the Edge function and the Node tests run the same code.

type ReadResult = { data?: unknown; count?: number | null; error?: { message?: string } | null };
type Query = PromiseLike<ReadResult> & {
  eq: (column: string, value: unknown) => Query;
  in: (column: string, values: string[]) => Query;
  or: (filter: string) => Query;
  gte: (column: string, value: string) => Query;
  lt: (column: string, value: string) => Query;
  order: (column: string, options: { ascending: boolean }) => Query;
  range: (from: number, to: number) => Query;
  limit: (rows: number) => Query;
};
export type ValueDb = { from: (table: string) => { select: (columns: string, options?: { count: "exact"; head: boolean }) => Query } };

export type MoneyTotal = { currency: string; cents: number };
export type ReportValue = {
  calls: { answered: number; prev_answered: number } | null;
  call_taps: { count: number; prev: number | null } | null;
  bookings: { requested: number; prev_requested: number; confirmed: number; waiting: number } | null;
  sales: { orders: number; prev_orders: number; totals: MoneyTotal[]; prev_totals: MoneyTotal[] } | null;
  won: { count: number; prev: number };
};
export type ValueWindow = { start: Date; end: Date; prevStart: Date };

const PAGE = 1000;
const MAX_PAGES = 50;

function must(result: ReadResult, what: string) {
  if (result.error) throw new Error(`Monthly report could not read ${what}: ${result.error.message || "unknown error"}`);
  return result;
}

const rowsOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value as Record<string, unknown>[] : []);

// Whole cents per currency, so adding many orders never drifts. Different currencies are never added together.
export function sumOrders(rows: unknown): MoneyTotal[] {
  const byCurrency = new Map<string, number>();
  for (const row of rowsOf(rows)) {
    const amount = Number(row?.grand_total);
    const currency = typeof row?.currency_code === "string" ? row.currency_code.trim().toUpperCase() : "";
    const refunded = row?.payment_status === "partially_refunded" ? Number(row.refunded) : 0;
    if (!Number.isFinite(refunded) || refunded < 0) continue;
    if (!Number.isFinite(amount) || amount <= refunded || !/^[A-Z]{3}$/.test(currency)) continue;
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + Math.round(amount * 100) - Math.round(refunded * 100));
  }
  return [...byCurrency].map(([currency, cents]) => ({ currency, cents })).sort((a, b) => b.cents - a.cents || a.currency.localeCompare(b.currency));
}

// The tap count saved in last month's report. Raw click events are deleted after 30 days, so last month cannot be counted again.
export function savedCallTaps(performanceSummary: unknown): number | null {
  const count = (performanceSummary as { value?: { call_taps?: { count?: unknown } } } | null)?.value?.call_taps?.count;
  return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
}

async function paidOrders(db: ValueDb, storefrontIds: string[], from: Date, to: Date) {
  const rows: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = must(await db.from("commerce_orders").select("id,grand_total,currency_code,payment_status,refunded:metadata->card_payment->>refunded")
      .in("storefront_id", storefrontIds)
      .in("payment_status", ["paid", "partially_refunded"])
      .eq("is_test", false)
      .gte("paid_at", from.toISOString()).lt("paid_at", to.toISOString())
      .order("id", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1), "paid orders");
    const batch = rowsOf(result.data);
    rows.push(...batch.filter((row) => row.payment_status === "paid" || Number(row.refunded) > 0)); // a part refund without its amount cannot be counted honestly
    if (batch.length < PAGE) return rows;
  }
  throw new Error("Monthly report could not read paid orders: more orders than one report can add up.");
}

export async function readReportValue(
  db: ValueDb,
  input: { clientId: string; projectId: string; window: ValueWindow; tracking: boolean; prevCallTaps: number | null },
): Promise<ReportValue> {
  const { clientId, projectId, window, tracking, prevCallTaps } = input;
  // Same scope rule as the lead counts: this project, plus older rows that were saved without a project.
  const projectScope = `project_id.eq.${projectId},project_id.is.null`;
  const head = { count: "exact" as const, head: true };
  const between = async (what: string, query: Query, column: string, from: Date, to: Date) =>
    must(await query.gte(column, from.toISOString()).lt(column, to.toISOString()), what).count ?? 0;

  const answeredCalls = (from: Date, to: Date) => between("answered calls", db.from("receptionist_calls").select("id", head)
    .eq("client_id", clientId).eq("status", "finished").or("outcome.is.null,outcome.not.in.(no_answer,error)"), "started_at", from, to);
  const bookings = (statuses: string[], from: Date, to: Date) => between("booking requests", db.from("booking_appointment_requests").select("id", head)
    .eq("client_id", clientId).or(projectScope).in("status", statuses), "created_at", from, to);
  const wonLeads = (from: Date, to: Date) => between("won customers", db.from("client_leads").select("id", head)
    .eq("client_id", clientId).or(projectScope).eq("status", "won"), "converted_at", from, to);
  // Taps on a phone number, from visitors who allowed analytics. Events are kept 30 days, so in a 31-day month the first day can be missing: this can
  // undercount a little and never overcounts.
  const phoneTaps = () => between("phone taps", db.from("website_analytics_events").select("id", head)
    .eq("project_id", projectId).eq("event_type", "click").eq("metadata->>destination_kind", "call"), "occurred_at", window.start, window.end);

  const [numbers, workspaces, storefronts] = await Promise.all([
    db.from("receptionist_numbers").select("id", head).eq("client_id", clientId),
    db.from("booking_workspaces").select("id", head).eq("client_id", clientId).or(projectScope),
    db.from("commerce_storefronts").select("id").eq("client_id", clientId).or(projectScope).limit(100),
  ]);
  const usesCalls = (must(numbers, "phone numbers").count ?? 0) > 0;
  const usesBooking = (must(workspaces, "booking setup").count ?? 0) > 0;
  const storefrontIds = rowsOf(must(storefronts, "stores").data).map((row) => String(row.id));

  const live = ["requested", "needs_review", "confirmed", "completed", "no_show"]; // declined and cancelled requests brought nothing in
  const [won, prevWon, calls, bookingValue, sales, taps] = await Promise.all([
    wonLeads(window.start, window.end),
    wonLeads(window.prevStart, window.start),
    usesCalls ? Promise.all([answeredCalls(window.start, window.end), answeredCalls(window.prevStart, window.start)]) : null,
    usesBooking ? Promise.all([
      bookings(live, window.start, window.end),
      bookings(live, window.prevStart, window.start),
      bookings(["confirmed", "completed"], window.start, window.end),
      bookings(["requested", "needs_review"], window.start, window.end),
    ]) : null,
    storefrontIds.length ? Promise.all([paidOrders(db, storefrontIds, window.start, window.end), paidOrders(db, storefrontIds, window.prevStart, window.start)]) : null,
    tracking ? phoneTaps() : null,
  ]);

  return {
    calls: calls ? { answered: calls[0], prev_answered: calls[1] } : null,
    call_taps: taps === null ? null : { count: taps, prev: prevCallTaps },
    bookings: bookingValue ? { requested: bookingValue[0], prev_requested: bookingValue[1], confirmed: bookingValue[2], waiting: bookingValue[3] } : null,
    sales: sales ? { orders: sales[0].length, prev_orders: sales[1].length, totals: sumOrders(sales[0]), prev_totals: sumOrders(sales[1]) } : null,
    won: { count: won, prev: prevWon },
  };
}

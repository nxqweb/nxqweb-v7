// The daily and weekly summary (/client/summary): calls, messages, bookings and store sales for any days the client picks. Plain functions, no React and no database.
// The numbers are counted fresh by the database each time (client_my_summary, draft 60). A product the client does not have is null and is left out, never shown as 0.
import { addDaysToDateKey } from "./bookingTime.ts";
import { csvFile } from "./csv.ts";

export type SummaryCalls = { answered: number; messages: number; bookings: number; passedOn: number; spam: number; missed: number; toDo: number; minutes: number };
export type SummaryStore = { orders: number; totals: { currency: string; cents: number }[]; items: { name: string; quantity: number }[] };
export type ClientSummary = {
  from: string; to: string; timeZone: string; websiteMessages: number;
  calls: SummaryCalls | null; bookings: { requested: number; waiting: number; appointments: number } | null; store: SummaryStore | null;
};
export interface SummaryGateway { load(from: string, to: string, timeZone: string): Promise<ClientSummary>; timeZone(): Promise<string> }

const rec = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map((row) => rec(row) ?? {}) : []);
export function readSummary(data: unknown): ClientSummary {
  const d = rec(data);
  if (!d || typeof d.from !== "string" || typeof d.to !== "string") throw new Error("summary answer is not readable");
  const c = rec(d.calls); const b = rec(d.bookings); const s = rec(d.store);
  return {
    from: d.from, to: d.to, timeZone: String(d.timezone ?? ""), websiteMessages: num(d.website_messages),
    calls: c ? { answered: num(c.answered), messages: num(c.messages), bookings: num(c.bookings), passedOn: num(c.passed_on), spam: num(c.spam), missed: num(c.missed), toDo: num(c.to_do), minutes: num(c.minutes) } : null,
    bookings: b ? { requested: num(b.requested), waiting: num(b.waiting), appointments: num(b.appointments) } : null,
    store: s ? {
      orders: num(s.orders), totals: list(s.totals).filter((t) => /^[A-Z]{3}$/.test(String(t.currency))).map((t) => ({ currency: String(t.currency), cents: num(t.cents) })),
      items: list(s.items).filter((i) => typeof i.name === "string").map((i) => ({ name: String(i.name), quantity: num(i.quantity) })),
    } : null,
  };
}

export type SummaryRange = "day" | "week";
// A day, or the seven days that end on it. Never later than today.
export function rangeFor(kind: SummaryRange, endKey: string): { from: string; to: string } { return { from: kind === "day" ? endKey : addDaysToDateKey(endKey, -6), to: endKey }; }
export function stepRange(kind: SummaryRange, endKey: string, direction: -1 | 1, todayKey: string): string {
  const next = addDaysToDateKey(endKey, direction * (kind === "day" ? 1 : 7));
  return next > todayKey ? todayKey : next;
}
const dayName = (key: string, year = false) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", ...(year ? { year: "numeric" as const } : {}) }).format(new Date(`${key}T12:00:00Z`));
export const rangeLabel = (from: string, to: string) => (from === to ? dayName(from, true) : `${dayName(from)} to ${dayName(to, true)}`);

export function moneyText(total: { currency: string; cents: number }): string {
  try {
    const format = new Intl.NumberFormat("en-US", { style: "currency", currency: total.currency });
    return format.format(total.cents / 100);
  } catch { return `${(total.cents / 100).toFixed(2)} ${total.currency}`; }
}
export type SummaryBlock = { key: "calls" | "store" | "bookings" | "website"; title: string; rows: { label: string; value: string }[] };
export function summaryBlocks(s: ClientSummary): SummaryBlock[] {
  const n = (value: number) => value.toLocaleString("en-US");
  const blocks: SummaryBlock[] = [];
  if (s.store) blocks.push({ key: "store", title: "Store", rows: [{ label: "Paid orders", value: n(s.store.orders) }, ...(s.store.totals.length ? s.store.totals.map((t) => ({ label: s.store!.totals.length > 1 ? `Sales in ${t.currency}` : "Sales", value: moneyText(t) })) : [{ label: "Sales", value: "None" }])] });
  if (s.calls) blocks.push({ key: "calls", title: "Phone", rows: [
    { label: "Calls answered", value: n(s.calls.answered) }, { label: "Messages taken", value: n(s.calls.messages) }, { label: "Bookings asked for", value: n(s.calls.bookings) }, { label: "Passed to a person", value: n(s.calls.passedOn) },
    { label: "Spam and blocked", value: n(s.calls.spam) }, { label: "Could not be answered", value: n(s.calls.missed) }, { label: "Minutes used", value: n(s.calls.minutes) },
  ] });
  if (s.bookings) blocks.push({ key: "bookings", title: "Bookings", rows: [{ label: "New requests", value: n(s.bookings.requested) }, { label: "Waiting for your answer", value: n(s.bookings.waiting) }, { label: "Appointments", value: n(s.bookings.appointments) }] });
  blocks.push({ key: "website", title: "Website", rows: [{ label: "New messages", value: n(s.websiteMessages) }] });
  return blocks;
}
export function summaryToCsv(s: ClientSummary): string {
  const rows: string[][] = [["Summary", s.from === s.to ? s.from : `${s.from} to ${s.to}`], ["Time zone", s.timeZone], []];
  for (const block of summaryBlocks(s)) for (const row of block.rows) rows.push([block.title, row.label, row.value]);
  if (s.store?.items.length) { rows.push([], ["Bought", "Item", "How many"]); for (const item of s.store.items) rows.push(["Store", item.name, String(item.quantity)]); }
  return csvFile(rows);
}

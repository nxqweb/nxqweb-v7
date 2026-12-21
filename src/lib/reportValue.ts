// "What your website brought in": turns the numbers saved in a monthly report into a headline and a few tiles. Pure, no network.
// Only what the report worker really counted is shown. A product the client does not use gets no tile, a number that could not be read is said to be
// unreadable, and different kinds of numbers are never added together (one phone call can also be a booking).

export type ValueTile = { key: string; label: string; value: string; change: string | null; hint: string };
export type ValueEstimate = { amount: string; how: string };
export type ReportValueView = { headline: string; tiles: ValueTile[]; unreadable: boolean; estimate: ValueEstimate | null };

type Money = { currency: string; cents: number };
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10_000_000 ? Math.floor(value) : null);
const moneyList = (value: unknown): Money[] => (Array.isArray(value) ? value : []).map(record)
  .filter((row) => typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency) && typeof row.cents === "number" && Number.isSafeInteger(row.cents) && row.cents > 0)
  .map((row) => ({ currency: row.currency as string, cents: row.cents as number }));

const number = (value: number) => value.toLocaleString("en-US");
const money = ({ currency, cents }: Money) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
const moneyText = (list: Money[]) => list.map(money).join(" + ");
const plural = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;

function change(now: number, before: number | null, show: (value: number) => string = number): string | null {
  if (before === null) return null;
  if (now === before) return "Same as the month before";
  return `${now > before ? "Up" : "Down"} from ${show(before)} the month before`;
}

// Compared only when both months are in one and the same currency; adding or comparing different currencies would be made up.
function moneyChange(now: Money[], before: Money[]): string | null {
  if (now.length > 1 || before.length > 1) return null;
  const currency = now[0]?.currency ?? before[0]?.currency;
  if (!currency || (now[0] && before[0] && now[0].currency !== before[0].currency)) return null;
  return change(now[0]?.cents ?? 0, before[0]?.cents ?? 0, (cents) => money({ currency, cents }));
}

// "What is one job or customer usually worth?" (draft 39): US dollars, kept in whole cents.
export const customerValueMin = 100;
export const customerValueMax = 10_000_000;

// "" means "remove it" (null). Anything that is not a plain amount from 1 to 100,000 dollars is undefined, so the screen can say so before saving.
export function parseCustomerValue(text: string): number | null | undefined {
  const clean = text.trim();
  if (!clean) return null;
  const match = /^\$?\s*(\d{1,6}|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return undefined;
  const cents = Number(match[1].replaceAll(",", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= customerValueMin && cents <= customerValueMax ? cents : undefined;
}

export const readCustomerValue = (data: unknown): number | null => {
  const cents = record(data).customer_value_cents;
  return typeof cents === "number" && Number.isInteger(cents) && cents >= customerValueMin && cents <= customerValueMax ? cents : null;
};

// The same person can be a confirmed booking AND an inquiry marked won, so the bigger count is used and the two are never added: this can only be too low.
function estimateFor(confirmed: number, won: number, customerValueCents: number | null): ValueEstimate | null {
  const jobs = Math.max(confirmed, won);
  if (!customerValueCents || jobs === 0) return null;
  const what = confirmed >= won ? plural(jobs, "confirmed booking", "confirmed bookings") : plural(jobs, "new customer", "new customers");
  const dollars = (cents: number) => money({ currency: "USD", cents }).replace(/\.00$/, "");
  return { amount: dollars(jobs * customerValueCents), how: `${what} × ${dollars(customerValueCents)}, the amount you typed.` };
}

export function buildValueView(performanceSummary: unknown, monthLabel: string, customerValueCents: number | null = null): ReportValueView | null {
  const perf = record(performanceSummary);
  if (perf.generated_from_real_data !== true) return null;
  const value = record(perf.value);
  const tiles: ValueTile[] = [];

  const sales = record(value.sales);
  const orders = count(sales.orders);
  const totals = moneyList(sales.totals);
  if (orders !== null) {
    tiles.push({
      key: "sales", label: "Sales", value: totals.length ? moneyText(totals) : "None yet", change: moneyChange(totals, moneyList(sales.prev_totals)),
      hint: `${plural(orders, "order", "orders")} you marked as paid. Refunded orders are left out.`,
    });
  }

  const booking = record(value.bookings);
  const bookings = count(booking.requested);
  if (bookings !== null) {
    const confirmed = count(booking.confirmed);
    tiles.push({
      key: "bookings", label: "Bookings", value: number(bookings), change: change(bookings, count(booking.prev_requested)),
      hint: confirmed === null ? "Booking requests." : `Booking requests. ${number(confirmed)} confirmed.`,
    });
  }

  const answered = count(record(value.calls).answered);
  if (answered !== null) {
    tiles.push({ key: "calls", label: "Calls answered", value: number(answered), change: change(answered, count(record(value.calls).prev_answered)), hint: "Answered by your phone receptionist." });
  }

  // Shown only above zero: websites built before phone taps were counted would otherwise show a false 0.
  const taps = count(record(value.call_taps).count);
  if (taps !== null && taps > 0) {
    tiles.push({ key: "taps", label: "Taps to call", value: number(taps), change: change(taps, count(record(value.call_taps).prev) || null), hint: "Visitors who tapped your phone number. We can't see if the call went through." });
  }

  const leads = count(perf.leads);
  if (leads !== null) {
    const urgent = count(perf.urgent_leads) ?? 0;
    tiles.push({ key: "inquiries", label: "Inquiries", value: number(leads), change: change(leads, count(perf.prev_leads)), hint: urgent > 0 ? `Messages from people interested in you. ${number(urgent)} urgent.` : "Messages from people interested in you." });
  }

  const won = count(record(value.won).count);
  if (won !== null && won > 0) {
    tiles.push({ key: "won", label: "New customers", value: number(won), change: change(won, count(record(value.won).prev)), hint: "Inquiries you marked as won." });
  }

  const views = perf.tracking === true ? count(perf.page_views) : null;
  if (views !== null) {
    tiles.push({ key: "views", label: "Page views", value: number(views), change: change(views, count(perf.prev_page_views)), hint: "Only visitors who allowed analytics are counted." });
  }
  if (tiles.length === 0) return null;

  const estimate = estimateFor(count(booking.confirmed) ?? 0, won ?? 0, customerValueCents);
  const headline = totals.length ? `Your website brought in ${moneyText(totals)} in ${monthLabel}.`
    : estimate ? `Your website brought in about ${estimate.amount} of work in ${monthLabel}.`
    : bookings ? `Your website brought you ${plural(bookings, "booking request", "booking requests")} in ${monthLabel}.`
    : answered ? `Your phone receptionist answered ${plural(answered, "call", "calls")} in ${monthLabel}.`
    : won ? `You won ${plural(won, "new customer", "new customers")} in ${monthLabel}.`
    : leads ? `Your website brought you ${plural(leads, "inquiry", "inquiries")} in ${monthLabel}.`
    : views ? `Your website was viewed ${plural(views, "time", "times")} in ${monthLabel}.`
    : `${monthLabel} was a quiet month.`;

  // null = the worker tried and could not read them. Missing = a report made before these numbers existed, which needs no warning.
  return { headline, tiles, unreadable: perf.value === null, estimate };
}

// The "Needs you" list on the client portal home: one short list of things that are waiting for the client, newest-first by importance, each with one link.
// Pure logic (no React) so a test can prove it. Only counts that are real and above zero appear; an empty list means "nothing is waiting".
export type NeedsYouInput = {
  newBookingRequests?: number | null; // appointment requests still marked New (Booking clients only)
  unpaidOrders?: number | null; // real orders not yet paid and not cancelled (Commerce clients only)
  newLeads?: number | null; // contact-form leads still marked New (read 100 at a time, so 100 means "100 or more")
  newCustomerRequests?: number | null; // custom orders and questions still marked New (Commerce clients only)
};
export type NeedsYouItem = { id: string; label: string; hint: string; href: string; count: number; priority: number };
export const leadsPageSize = 100;

const whole = (value: unknown): number => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), 9999) : 0; };
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// Fixed order, most urgent first (someone is waiting on a time or on money before someone is simply asking): booking requests, unpaid orders, new leads, customer requests.
export function buildNeedsYou(input: NeedsYouInput): NeedsYouItem[] {
  const items: NeedsYouItem[] = [];
  const bookings = whole(input.newBookingRequests);
  if (bookings > 0) items.push({ id: "booking-requests", priority: 1, label: `${bookings} new appointment ${plural(bookings, "request", "requests")}`, hint: "Customers are waiting to hear back. Confirm, decline or say you are on it.", href: "/client/booking", count: bookings });
  const unpaid = whole(input.unpaidOrders);
  if (unpaid > 0) items.push({ id: "unpaid-orders", priority: 2, label: `${unpaid} ${plural(unpaid, "order", "orders")} waiting for payment`, hint: "Confirm the payment once the money has arrived so the order can move on.", href: "/client/commerce/orders", count: unpaid });
  const leads = whole(input.newLeads);
  if (leads > 0) items.push({ id: "new-leads", priority: 3, label: `${leads >= leadsPageSize ? `${leadsPageSize}+` : leads} new ${plural(leads, "lead", "leads")}`, hint: "People who contacted your website. Reply, then mark them contacted.", href: "/client/business/leads", count: leads });
  const asks = whole(input.newCustomerRequests);
  if (asks > 0) items.push({ id: "customer-requests", priority: 4, label: `${asks} new customer ${plural(asks, "request", "requests")}`, hint: "Custom orders and questions from your customers are waiting for an answer.", href: "/client/commerce/requests", count: asks });
  return items.sort((a, b) => a.priority - b.priority);
}

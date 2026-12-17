// The "Needs you" list on the client portal home: one short list of things that are waiting for the client, newest-first by importance, each with one link.
// Pure logic (no React) so a test can prove it. Only counts that are real and above zero appear; an empty list means "nothing is waiting".
export type NeedsYouInput = {
  newBookingRequests?: number | null; // appointment requests still marked New (Booking clients only)
};
export type NeedsYouItem = { id: string; label: string; hint: string; href: string; count: number };

const whole = (value: unknown): number => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.min(Math.trunc(n), 9999) : 0; };
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export function buildNeedsYou(input: NeedsYouInput): NeedsYouItem[] {
  const items: NeedsYouItem[] = [];
  const bookings = whole(input.newBookingRequests);
  if (bookings > 0) {
    items.push({
      id: "booking-requests",
      label: `${bookings} new appointment ${plural(bookings, "request", "requests")}`,
      hint: "Customers are waiting to hear back. Confirm, decline or say you are on it.",
      href: "/client/booking",
      count: bookings,
    });
  }
  return items.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

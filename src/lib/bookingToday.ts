// The "Today" view for a business with Booking: what is on the calendar today and which requests are still waiting for an answer. Plain logic so a Node test can check it.
// Pass every upcoming appointment (not only today's) so confirmed requests can be told apart from waiting ones. Read-only: nothing here confirms, cancels, charges or messages anyone (the full booking screen does the answering).
import type { AppointmentRow } from "./bookingAppointments";
import type { BookingRequestRow } from "./bookingGateway";

export type TodayAppointment = { id: string; startsAtMs: number; endsAtMs: number; name: string; serviceName: string; contact: string; phoneHref: string };
export type TodayRequest = { id: string; requestedStartAt: string; startMs: number; name: string; serviceName: string; contact: string; phoneHref: string; status: string };
export type TodayView = { dayLabel: string; appointments: TodayAppointment[]; waiting: TodayRequest[]; nextUpId: string | null };

const dayKey = (ms: number, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

// A phone link only for a plain phone number (digits, +, spaces, dashes, brackets, dots): anything else is shown as text and never becomes a link.
export function phoneHref(phone: string): string {
  const t = String(phone ?? "").trim();
  if (!/^[0-9+()\-. ]{7,40}$/.test(t)) return "";
  const digits = t.replace(/[^0-9+]/g, "");
  return /^\+?[0-9]{7,20}$/.test(digits) ? `tel:${digits}` : "";
}

const contactOf = (r: BookingRequestRow | undefined) => (r ? r.contactEmail || r.contactPhone || "" : "");

export function buildTodayView(appointments: AppointmentRow[], requests: BookingRequestRow[], timeZone: string, nowMs: number): TodayView {
  const today = dayKey(nowMs, timeZone);
  const byId = new Map(requests.map((r) => [r.id, r]));
  // A confirmed request keeps its status; "confirmed" is read from the appointments (owner decision B1), so a request that already has an appointment is not waiting for an answer.
  const confirmed = new Set(appointments.flatMap((a) => (a.requestId ? [a.requestId] : [])));
  const todays = appointments
    .filter((a) => dayKey(a.startsAtMs, timeZone) === today)
    .sort((a, b) => a.startsAtMs - b.startsAtMs)
    .map((a): TodayAppointment => {
      const r = a.requestId ? byId.get(a.requestId) : undefined;
      return { id: a.id, startsAtMs: a.startsAtMs, endsAtMs: a.endsAtMs, name: r?.contactName || "A customer", serviceName: r?.serviceName || "", contact: contactOf(r), phoneHref: phoneHref(r?.contactPhone ?? "") };
    });
  const waiting = requests
    .filter((r) => !confirmed.has(r.id) && (r.status === "requested" || r.status === "needs_review") && Number.isFinite(Date.parse(r.requestedStartAt)) && Date.parse(r.requestedStartAt) >= nowMs - 3600000)
    .map((r): TodayRequest => ({ id: r.id, requestedStartAt: r.requestedStartAt, startMs: Date.parse(r.requestedStartAt), name: r.contactName || "A customer", serviceName: r.serviceName, contact: contactOf(r), phoneHref: phoneHref(r.contactPhone), status: r.status }))
    .sort((a, b) => a.startMs - b.startMs);
  const next = todays.find((a) => a.endsAtMs > nowMs) ?? null;
  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" }).format(new Date(nowMs));
  return { dayLabel, appointments: todays, waiting, nextUpId: next ? next.id : null };
}

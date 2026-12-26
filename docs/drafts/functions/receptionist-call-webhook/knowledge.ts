// What the AI receptionist knows about a business: the SAME facts its website shows, plus the business's own written answers. Pure: the caller loads the rows and passes
// them in, so the offline test runs it against made-up businesses. No environment reads, no network, no logging.
//
// Sources, in the order they are trusted (a capped list keeps the most trusted lines):
//   1. who the business is (name, type, area) from the saved website plan (projects.build_plan), the same place the website builder reads;
//   2. the business's own answers (site assistant, migration 278), written by the business, so they come before anything an AI helped write;
//   3. services and their website descriptions (build plan);
//   4. appointment requests, ONLY when the booking page is on and the client has Booking (services, weekly hours, notice and cancellation policy);
//   5. the website's About text and trust points (build plan).
// Never included: prices or amounts (the receptionist must never state one; they are cut out even if the business wrote them), the contact person's name,
// phone numbers (the caller is already on the phone; hand-off has its own number), links, and anything from another client.
import { sanitizeCallerText } from "./core.ts";

export type KnowledgeAnswer = { question: string; answer: string };
export type KnowledgeBookingService = { name: string; durationMinutes: number; active: boolean };
export type KnowledgeBookingHours = { weekday: number; start: string; end: string };
export type KnowledgeBooking = {
  open: boolean; // the page is on, ready, and the client's Booking is usable (migration 312); false = say nothing about appointments
  timezone: string;
  services: KnowledgeBookingService[];
  hours: KnowledgeBookingHours[];
  minimumLeadMinutes: number;
  maximumAdvanceDays: number;
  cancellationPolicy: string;
};
export type KnowledgeInput = { buildPlan: unknown; answers: KnowledgeAnswer[]; booking: KnowledgeBooking | null };

export const MAX_FACTS = 50; // the same cap buildFactsBlock applies
const MAX_ANSWERS = 30;
const MAX_SERVICES = 8; // the website plan holds at most 8 services
const MAX_TRUST = 3;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// Amounts are cut out: "$40", "40 dollars", "USD 40", "40,00 €". The rule "never state a price" is also in the AI's rules; this is the second lock.
// A number ends on a digit, so "$25.50," keeps its comma. A currency sign after the number has no word boundary, so it gets its own branch.
const NUM = String.raw`\d(?:[\d.,]*\d)?`;
const MONEY = new RegExp(`[$€£¥₹]\\s?${NUM}(?:\\s?[kK]\\b)?|${NUM}\\s?[$€£¥₹]|${NUM}\\s?(?:dollars?|usd|eur|euros?|pounds?|gbp)\\b|\\b(?:usd|eur|gbp)\\s?${NUM}`, "gi");
function clean(value: unknown, max: number): string | null {
  const text = sanitizeCallerText(value, max * 2);
  if (!text) return null;
  const noMoney = text.replace(MONEY, "[price on request]");
  const noMail = noMoney.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, (m) => (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(m) ? m : ""));
  const out = noMail.replace(/\s+/g, " ").trim().slice(0, max).trim();
  return out.length ? out : null;
}

const hhmm = (value: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null);
function hoursLines(hours: KnowledgeBookingHours[], timezone: string): string[] {
  const byDay = new Map<number, string[]>();
  for (const h of hours) {
    const start = hhmm(String(h.start)); const end = hhmm(String(h.end));
    if (!Number.isInteger(h.weekday) || h.weekday < 0 || h.weekday > 6 || !start || !end || end <= start) continue;
    byDay.set(h.weekday, [...(byDay.get(h.weekday) ?? []), `${start} to ${end}`]);
  }
  if (!byDay.size) return [];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const days = order.map((d) => `${WEEKDAYS[d]} ${byDay.has(d) ? byDay.get(d)!.join(" and ") : "closed"}`);
  const zone = clean(timezone, 60);
  return [`Hours for appointment requests${zone ? ` (${zone} time)` : ""}: ${days.join("; ")}.`];
}

export function buildBusinessKnowledge(input: KnowledgeInput): string[] {
  const plan = record(input.buildPlan);
  const business = record(plan.business);
  const content = record(plan.content_strategy);
  const facts: string[] = [];
  const push = (line: string | null) => { if (line && facts.length < MAX_FACTS && !facts.includes(line)) facts.push(line); };

  // 1. who the business is
  const name = clean(business.name, 120);
  push(name ? `Business name: ${name}.` : null);
  const type = clean(business.type, 120);
  push(type ? `Type of business: ${type}.` : null);
  const area = clean(business.service_area, 200);
  push(area ? `Area served: ${area}.` : null);
  const email = clean(business.contact_email, 120);
  push(email && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email) ? `Email for written questions: ${email}.` : null);

  // 2. the business's own answers
  for (const a of list(input.answers).slice(0, MAX_ANSWERS)) {
    const q = clean(record(a).question, 200); const ans = clean(record(a).answer, 400);
    push(q && ans ? `Q: ${q} A: ${ans}` : null);
  }

  // 3. services as the website shows them
  const services = list(plan.services).map((s) => clean(s, 120)).filter((s): s is string => Boolean(s)).slice(0, MAX_SERVICES);
  push(services.length ? `Services offered: ${services.join(", ")}.` : null);
  for (const raw of list(content.service_descriptions).slice(0, MAX_SERVICES)) {
    const item = record(raw);
    const service = clean(item.service, 120); const description = clean(item.description, 300);
    if (service && description && services.some((s) => s.toLowerCase() === service.toLowerCase())) push(`About ${service}: ${description}`);
  }

  // 4. appointment requests, only when the page is really open
  const booking = input.booking;
  if (booking && booking.open) {
    const shown = list(booking.services).map(record).filter((s) => s.active === true)
      .map((s) => { const n = clean(s.name, 80); const d = Number(s.durationMinutes); return n ? (Number.isInteger(d) && d > 0 && d <= 1440 ? `${n} (${d} minutes)` : n) : null; })
      .filter((s): s is string => Boolean(s)).slice(0, 20);
    if (shown.length) {
      push(`Appointment requests can be made for: ${shown.join(", ")}. A request is not a confirmed appointment; the business replies to confirm.`);
      for (const line of hoursLines(list(booking.hours).map((h) => record(h) as unknown as KnowledgeBookingHours), booking.timezone)) push(line);
      const lead = Number(booking.minimumLeadMinutes); const ahead = Number(booking.maximumAdvanceDays);
      const leadText = Number.isInteger(lead) && lead > 0 ? (lead % 60 === 0 ? `${lead / 60} hour${lead === 60 ? "" : "s"}` : `${lead} minutes`) : null;
      const aheadText = Number.isInteger(ahead) && ahead > 0 ? `${ahead} day${ahead === 1 ? "" : "s"}` : null;
      if (leadText || aheadText) push(`Requests need ${leadText ? `at least ${leadText} notice` : "some notice"}${aheadText ? ` and can be up to ${aheadText} ahead` : ""}.`);
      const policy = clean(booking.cancellationPolicy, 300);
      push(policy ? `Cancellation policy: ${policy}` : null);
    }
  }

  // 5. the website's own words
  const about = clean(content.about_summary, 400);
  push(about ? `About the business: ${about}` : null);
  const trust = list(content.trust_points).map((t) => clean(t, 160)).filter((t): t is string => Boolean(t)).slice(0, MAX_TRUST);
  push(trust.length ? `What the website highlights: ${trust.join("; ")}.` : null);

  return facts;
}

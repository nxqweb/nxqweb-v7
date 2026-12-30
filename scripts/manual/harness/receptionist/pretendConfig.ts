// Pretend calls for the Receptionist tab and the summary page. In memory only; a reload starts over. ?gw=fail makes every save fail, ?gw=down makes every read fail, ?empty=1 is a brand new business.
import type { ClientSummary, SummaryGateway } from "../../../../src/lib/clientSummary";
import { CALLS_PER_PAGE, emptyReceptionistState, type ReceptionistCall, type ReceptionistGateway } from "../../../../src/lib/receptionist";
import type { CalendarConnection, CalendarConnector, CalendarSource } from "../../../../src/lib/calendarConnections";
import type { CalendarBooking, CalendarEvent, ClientNote } from "../../../../src/lib/receptionistTab";
import { addDaysToDateKey, localDateKey, zonedTimeToUtcMs } from "../../../../src/lib/bookingTime";
import { weekStart } from "../../../../src/lib/receptionistTab";

const params = new URLSearchParams(window.location.search);
const mode = params.get("gw"); const empty = params.get("empty") === "1";
const zone = "America/Los_Angeles";
const log = (name: string, value: unknown) => { const w = window as unknown as { __saves?: unknown[] }; w.__saves = [...(w.__saves ?? []), { name, value }]; };
const reads = () => { if (mode === "down") throw new Error("relation receptionist_calls does not exist"); };
const writes = () => { if (mode === "fail") throw new Error("duplicate key value violates unique constraint"); };
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const call = (id: string, minutes: number, change: Partial<ReceptionistCall>): ReceptionistCall => ({
  id, startedAt: ago(minutes), status: "finished", outcome: "lead_created", durationSeconds: 95, billedMinutes: 2, summary: null, hasLead: true, hasBookingRequest: false, blockedReason: "", callerName: "", callerPhone: "",
  message: "", urgency: "normal", done: false, loopStopped: false, callerBlocked: false, callerHidden: false, ...change,
});
let calls: ReceptionistCall[] = empty ? [] : [
  call("c1", 4, { callerName: "Maya Torres", callerPhone: "+15550100101", summary: "Water is coming through the kitchen ceiling. Wants someone today.", urgency: "emergency", durationSeconds: 71 }),
  call("c2", 22, { callerName: "Jordan Lee", callerPhone: "+15550100102", summary: "Asks for a visit on Thursday afternoon to look at a water heater. Email: jordan@example.com.", outcome: "booking_requested", hasBookingRequest: true }),
  call("c3", 41, { status: "blocked", outcome: null, blockedReason: "spam_likely", hasLead: false, durationSeconds: null, billedMinutes: null }),
  call("c4", 58, { callerName: "Sam Okafor", callerPhone: "+15550100104", summary: "Wanted to talk to a person. Nobody picked up, so the assistant took a message.", loopStopped: true, durationSeconds: 128, billedMinutes: 3 }),
  call("c5", 60 * 26, { callerName: "Priya Shah", callerPhone: "+15550100105", summary: "Asked about opening hours on Saturday and left a number.", done: true }),
  call("c6", 60 * 27, { outcome: "no_answer", hasLead: false, durationSeconds: 8, billedMinutes: 0, callerHidden: true }),
  ...Array.from({ length: 30 }, (_, i) => call(`old-${i}`, 60 * 30 + i * 300, { callerName: `Caller ${i + 1}`, callerPhone: "+15550100199", summary: `Older message number ${i + 1}.`, done: true })),
];
let notes: ClientNote[] = empty ? [] : [
  { id: "n1", body: "Water heater parts arrive Wednesday. Call Jordan once they are here.", pinned: true, fromCall: false, updatedAt: ago(90) },
  { id: "n2", body: "Water is coming through the kitchen ceiling. Wants someone today.", pinned: false, fromCall: true, updatedAt: ago(4) },
  { id: "n3", body: "Asked about opening hours on Saturday and left a number.", pinned: false, fromCall: true, updatedAt: ago(60 * 26) },
];
const today = localDateKey(Date.now(), zone); const monday = weekStart(today);
const at = (key: string, time: string) => zonedTimeToUtcMs(key, time, zone) ?? Date.now();
const event = (id: string, key: string, from: string, to: string, title: string, change: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title, startsAtMs: at(key, from), endsAtMs: at(key, to), allDay: false, blocksBooking: true, source: "client", ...change });
let events: CalendarEvent[] = empty ? [] : [event("e1", today, "12:00", "13:00", "Lunch"), event("call", addDaysToDateKey(today, today === addDaysToDateKey(monday, 6) ? 0 : 1), "14:00", "15:00", "Asked by phone: Lena Ortiz", { source: "call", blocksBooking: false }), event("e2", addDaysToDateKey(monday, 5), "00:00", "23:59", "Family day"), event("e3", addDaysToDateKey(monday, 1), "16:00", "17:00", "Order parts", { blocksBooking: false })];
const booking = (id: string, key: string, from: string, to: string, title: string, who: string, waiting = false): CalendarBooking => ({ id, startsAtMs: at(key, from), endsAtMs: at(key, to), title, who, waiting });
const bookings = empty ? [] : [booking("b1", today, "09:00", "10:00", "Leak repair", "Ana Ruiz"), booking("b2", today, "15:00", "16:30", "Drain cleaning", "Tom Becker"), booking("b3", addDaysToDateKey(monday, 3), "14:00", "15:00", "Water heater visit", "Jordan Lee", true), booking("b4", addDaysToDateKey(monday, 0), "10:00", "11:00", "Leak repair", "Lena Hoff")];
const settings = { ...emptyReceptionistState.settings, exists: true, ownerAllowed: true, enabled: true, greetingName: "Bright Pipe Plumbing", handoffNumber: "+15550100900", businessLine: "+15550100800", urgentKeywords: ["burst pipe", "flooding"], monthlyMinuteCap: 200, askFor: ["address" as const, "best_time" as const], setupDone: params.get("setup") !== "new" };
// Connected calendars. ?google=on offers the sign-in; pretend Google sends the person straight back.
let connections: CalendarConnection[] = [];
const added = (source: CalendarSource, kind: "link" | "account"): CalendarConnection => ({ source, kind, status: "ok", problem: "", lastOkAt: ago(0), busyCount: 1 });
function connect(source: CalendarSource, kind: "link" | "account") {
  connections = [...connections.filter((c) => c.source !== source), added(source, kind)];
  events = [...events.filter((e) => e.source !== source), event(`busy-${source}`, today, "17:00", "18:00", "", { source })];
}
const calendars: CalendarConnector | null = params.get("calendars") === "off" ? null : {
  googleSignIn: params.get("google") === "on" || params.has("state"),
  async list() { reads(); return copy(connections); },
  async connectLink(input, timeZone) {
    writes(); log("link", { input, timeZone });
    const source = (["google", "outlook"] as const).find((item) => input.includes(item)) ?? (input.includes("icloud") ? "apple" : null);
    if (!source) return { ok: false, reason: "link_unknown" };
    connect(source, "link"); return { ok: true };
  },
  async startGoogle() { log("google", "start"); return { ok: true, url: "https://accounts.google.com/pretend" }; },
  async finishGoogle(code) { log("finish", code); if (!code) return { ok: false, reason: "sign_in_cancelled" }; connect("google", "account"); return { ok: true }; },
  async look() { return { ok: false, reason: "just_looked" }; },
  async remove(source) { writes(); log("remove", source); connections = connections.filter((c) => c.source !== source); events = events.filter((e) => e.source !== source); return { ok: true }; },
};
let link: string | null = null;
let counter = 100;

export const receptionistGateway: ReceptionistGateway | null = mode === "none" ? null : {
  async load() { reads(); const cap = Math.min(settings.monthlyMinuteCap, settings.minuteLimit ?? settings.monthlyMinuteCap); return copy({ settings, usage: { minutesUsed: empty ? 0 : 128, monthlyMinuteCap: cap, planMinutes: settings.monthlyMinuteCap, callsThisMonth: calls.length }, calls: calls.slice(0, CALLS_PER_PAGE) }); },
  async save(input) {
    writes(); log("save", input);
    if (input.handoffNumber && input.handoffNumber === settings.businessLine) return { ok: false, reason: "handoff_number_loops" };
    if (input.enabled !== null) settings.enabled = input.enabled;
    if (input.greetingName !== null) settings.greetingName = input.greetingName;
    if (input.handoffNumber !== null) settings.handoffNumber = input.handoffNumber;
    if (input.urgentKeywords !== null) settings.urgentKeywords = input.urgentKeywords;
    return { ok: true };
  },
  async saveOptions(input) { writes(); log("options", input); Object.assign(settings, input); return { ok: true }; },
  async saveSetup(input) { writes(); log("setup", input); const { done, ...rest } = input; Object.assign(settings, rest); if (done) settings.setupDone = true; return { ok: true }; },
  calendars,
  async calls({ filter, search, before }) {
    reads();
    const word = search.trim().toLowerCase();
    return copy(calls.filter((c) => (!before || c.startedAt < before) && (!word || `${c.summary} ${c.callerName} ${c.callerPhone}`.toLowerCase().includes(word))
      && (filter === "all" || (filter === "todo" ? !c.done && c.status === "finished" && (c.hasLead || c.hasBookingRequest) : filter === "messages" ? c.hasLead : filter === "bookings" ? c.hasBookingRequest : c.status === "blocked"))).slice(0, CALLS_PER_PAGE));
  },
  async markDone(id, done) { writes(); log("done", { id, done }); calls = calls.map((c) => (c.id === id ? { ...c, done } : c)); },
  async blockCaller(id, callerBlocked) { writes(); log("block", { id, callerBlocked }); calls = calls.map((c) => (c.id === id ? { ...c, callerBlocked } : c)); return { ok: true }; },
  async notes() { reads(); return copy(notes); },
  async saveNote(input) { writes(); log("note", input); notes = input.id ? notes.map((n) => (n.id === input.id ? { ...n, body: input.body, pinned: input.pinned, updatedAt: ago(0) } : n)) : [{ id: `n${counter++}`, body: input.body, pinned: input.pinned, fromCall: false, updatedAt: ago(0) }, ...notes]; },
  async deleteNote(id) { writes(); notes = notes.filter((n) => n.id !== id); },
  async calendar(fromIso, toIso) { reads(); const from = Date.parse(fromIso); const to = Date.parse(toIso); const inside = (i: { startsAtMs: number; endsAtMs: number }) => i.startsAtMs < to && i.endsAtMs > from; return copy({ timeZone: zone, hasBooking: true, events: events.filter(inside), bookings: bookings.filter(inside) }); },
  async saveEvent(input) {
    writes(); log("event", input);
    const next: CalendarEvent = { id: input.id ?? `e${counter++}`, title: input.title, startsAtMs: Date.parse(input.startsAtIso), endsAtMs: Date.parse(input.endsAtIso), allDay: input.allDay, blocksBooking: input.blocksBooking, source: "client" };
    events = [...events.filter((e) => e.id !== next.id), next];
  },
  async deleteEvent(id) { writes(); events = events.filter((e) => e.id !== id); },
  calendarLink: params.get("link") === "off" ? null : { async since() { return link; }, async create() { writes(); link = ago(0); return `https://example.invalid/calendar-feed/${String(counter++).repeat(22).slice(0, 64).padEnd(64, "0")}.ics`; }, async end() { writes(); link = null; } },
};

export const summaryGateway: SummaryGateway | null = mode === "none" ? null : {
  async timeZone() { return zone; },
  async load(from, to) {
    reads();
    const days = from === to ? 1 : 7;
    const summary: ClientSummary = {
      from, to, timeZone: zone, websiteMessages: 2 * days, calls: { answered: 5 * days, messages: 4 * days, bookings: days, passedOn: days, spam: 2 * days, missed: 0, toDo: 3, minutes: 11 * days }, bookings: { requested: 2 * days, waiting: 1, appointments: 3 * days },
      store: params.get("store") === "off" ? null : { orders: 7 * days, totals: [{ currency: "USD", cents: 21_850 * days }], items: Array.from({ length: 14 }, (_, i) => ({ name: ["Vanilla candle (Large)", "Lavender candle", "Gift box", "Cedar candle"][i] ?? `Candle number ${i + 1}`, quantity: Math.max(1, 9 - i) * days })) },
    };
    return summary;
  },
};

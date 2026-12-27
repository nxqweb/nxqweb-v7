// Gateways for the Receptionist tab and the summary page: they call the client functions of migration 306 and draft 60 (docs/drafts/migrations/60_receptionist_tab.sql).
// Only used once the switches in src/lib/receptionistConfig.ts are set. Reads go through the row rules (a client sees only its own rows); every write goes through a function that works for the
// signed-in business only.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OwnerBookingGateway } from "./bookingGateway";
import { readSummary, type SummaryGateway } from "./clientSummary.ts";
import { CALLS_PER_PAGE, emptyReceptionistState, isAskKey, type ReceptionistCall, type ReceptionistGateway, type ReceptionistState, type SaveAnswer } from "./receptionist.ts";
import { AGREED_VERSION, readConnections, type CalendarConnector, type ConnectAnswer } from "./calendarConnections.ts";
import { isPurpose, readOpenHours } from "./receptionistSetup.ts";
import type { CalendarBooking, CalendarData, CalendarEvent, ClientNote } from "./receptionistTab";

type Raw = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
const rows = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(rec) : []);
const STATUSES = ["active", "finished", "blocked", "unknown_end"] as const;
const SOURCES = ["client", "call", "google", "apple", "outlook"] as const;

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const answer = (value: unknown): SaveAnswer => { const data = rec(value); return data.ok === true ? { ok: true } : { ok: false, reason: text(data.reason) }; };
const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };

export function parseCall(row: Raw): ReceptionistCall {
  const status = STATUSES.find((item) => item === row.status) ?? "finished";
  return {
    id: text(row.id), startedAt: text(row.started_at), status, outcome: typeof row.outcome === "string" ? row.outcome : null,
    durationSeconds: typeof row.duration_seconds === "number" ? row.duration_seconds : null, billedMinutes: typeof row.billed_minutes === "number" ? row.billed_minutes : null,
    summary: typeof row.summary === "string" ? row.summary : null, hasLead: typeof row.lead_id === "string", hasBookingRequest: typeof row.booking_request_id === "string",
    blockedReason: text(row.blocked_reason), callerName: text(row.contact_name), callerPhone: text(row.contact_phone), message: text(row.message), urgency: text(row.urgency),
    done: typeof row.handled_at === "string", loopStopped: row.loop_stopped === true, callerBlocked: row.caller_blocked === true, callerHidden: row.caller_hidden === true,
  };
}
const parseNote = (row: Raw): ClientNote => ({ id: text(row.id), body: text(row.body), pinned: row.pinned === true, fromCall: row.source === "call", updatedAt: text(row.updated_at) });
export function parseEvent(row: Raw): CalendarEvent {
  return {
    id: text(row.id), title: text(row.title), startsAtMs: Date.parse(text(row.starts_at)), endsAtMs: Date.parse(text(row.ends_at)), allDay: row.all_day === true, blocksBooking: row.blocks_booking === true,
    source: SOURCES.find((item) => item === row.source) ?? "client",
  };
}
async function zoneOf(booking: OwnerBookingGateway | null): Promise<{ timeZone: string; hasBooking: boolean }> {
  const setup = booking ? await booking.load() : null;
  return setup?.available && setup.hasWorkspace ? { timeZone: setup.timezone || deviceZone(), hasBooking: true } : { timeZone: deviceZone(), hasBooking: false };
}
// Confirmed appointments, plus requests in these days that still wait for an answer.
async function bookingsBetween(booking: OwnerBookingGateway, fromIso: string, toIso: string): Promise<CalendarBooking[]> {
  const [requests, appointments] = await Promise.all([booking.listRequests(""), booking.appointments ? booking.appointments.listAppointments(fromIso, toIso) : []]);
  const byId = new Map(requests.map((request) => [request.id, request]));
  const confirmed = new Set(appointments.map((appointment) => appointment.requestId));
  const waiting = requests.filter((r) => (r.status === "requested" || r.status === "needs_review") && !confirmed.has(r.id) && r.requestedStartAt >= fromIso && r.requestedStartAt < toIso);
  return [
    ...appointments.map((a) => { const r = a.requestId ? byId.get(a.requestId) : undefined; return { id: a.id, startsAtMs: a.startsAtMs, endsAtMs: a.endsAtMs, title: r?.serviceName || "Appointment", who: r?.contactName || "A customer", waiting: false }; }),
    ...waiting.map((r) => ({ id: r.id, startsAtMs: Date.parse(r.requestedStartAt), endsAtMs: Date.parse(r.requestedStartAt) + 3_600_000, title: r.serviceName || "Booking request", who: r.contactName || "A customer", waiting: true })),
  ];
}

// The private link and the Google sign-in are handled by the calendar-connect function; this page never keeps either. Only the list comes straight from the database.
function calendarConnector(supabase: SupabaseClient, googleSignIn: boolean): CalendarConnector {
  const ask = async (body: Raw): Promise<ConnectAnswer> => {
    const result = await supabase.functions.invoke("calendar-connect", { body });
    if (result.error) return { ok: false };
    const data = rec(result.data);
    return data.ok === true ? { ok: true, url: text(data.url) } : { ok: false, reason: text(data.reason) };
  };
  return {
    googleSignIn,
    async list() { return readConnections(check(await supabase.rpc("client_my_calendar_connections"))); },
    connectLink: (link, timeZone) => ask({ action: "link", link, time_zone: timeZone, agreed: AGREED_VERSION }),
    startGoogle: () => ask({ action: "google_start", agreed: AGREED_VERSION }),
    finishGoogle: (code, state) => ask({ action: "google_finish", code, state }),
    look: () => ask({ action: "look" }),
    remove: (source) => ask({ action: "remove", source }),
  };
}

export function createReceptionistGateway(supabase: SupabaseClient, options: { bookings?: OwnerBookingGateway | null; calendarFeedUrl?: string | null; calendarConnect?: { googleSignIn: boolean } | null } = {}): ReceptionistGateway {
  const booking = options.bookings ?? null;
  const readCalls = async (filter: string, search: string, before: string | null) => rows(check(await supabase.rpc("client_my_receptionist_calls", { p_filter: filter, p_search: search.trim() || null, p_before: before, p_limit: CALLS_PER_PAGE }))).map(parseCall);
  return {
    async load(): Promise<ReceptionistState> {
      const usage = rec(check(await supabase.rpc("client_my_receptionist_usage")));
      const s = check(await supabase.from("receptionist_settings")
        .select("owner_allowed, enabled, greeting_name, handoff_number, urgent_keywords, monthly_minute_cap, per_call_limit_seconds, business_line, ask_for, client_minute_limit, retention_days, block_spam, purposes, open_hours, time_zone, pass_on_when_closed, avoid_topics, setup_done_at").maybeSingle()) as Raw | null;
      return {
        settings: s ? {
          exists: true, ownerAllowed: s.owner_allowed === true, enabled: s.enabled === true, greetingName: text(s.greeting_name), handoffNumber: text(s.handoff_number),
          urgentKeywords: Array.isArray(s.urgent_keywords) ? (s.urgent_keywords as unknown[]).filter((w): w is string => typeof w === "string") : [],
          monthlyMinuteCap: num(s.monthly_minute_cap), perCallSeconds: num(s.per_call_limit_seconds) || 300, businessLine: text(s.business_line), askFor: Array.isArray(s.ask_for) ? s.ask_for.filter(isAskKey) : [],
          minuteLimit: typeof s.client_minute_limit === "number" ? s.client_minute_limit : null, retentionDays: num(s.retention_days) || 90, blockSpam: s.block_spam !== false,
          purposes: Array.isArray(s.purposes) ? s.purposes.filter(isPurpose) : ["bookings", "questions"], openHours: readOpenHours(s.open_hours), timeZone: text(s.time_zone), passOnWhenClosed: s.pass_on_when_closed !== false,
          avoidTopics: Array.isArray(s.avoid_topics) ? s.avoid_topics.map(text).filter(Boolean) : [], setupDone: typeof s.setup_done_at === "string",
        } : emptyReceptionistState.settings,
        usage: { minutesUsed: num(usage.minutes_used), monthlyMinuteCap: num(usage.monthly_minute_cap), planMinutes: num(usage.plan_minutes), callsThisMonth: num(usage.calls_this_month) },
        calls: await readCalls("all", "", null),
      };
    },
    async save(input) {
      return answer(check(await supabase.rpc("client_update_my_receptionist", {
        target_enabled: input.enabled, target_greeting_name: input.greetingName, target_handoff_number: input.handoffNumber, target_keywords: input.urgentKeywords,
      })));
    },
    async saveOptions(input) {
      return answer(check(await supabase.rpc("client_save_my_receptionist_options", {
        p_options: { business_line: input.businessLine, ask_for: input.askFor, minute_limit: input.minuteLimit, retention_days: input.retentionDays, block_spam: input.blockSpam },
      })));
    },
    async saveSetup(input) {
      return answer(check(await supabase.rpc("client_save_my_receptionist_setup", {
        p_setup: { purposes: input.purposes, open_hours: input.openHours, time_zone: input.timeZone, pass_on_when_closed: input.passOnWhenClosed, avoid_topics: input.avoidTopics, done: input.done },
      })));
    },
    calendars: options.calendarConnect ? calendarConnector(supabase, options.calendarConnect.googleSignIn) : null,
    calls: (query) => readCalls(query.filter, query.search, query.before),
    async markDone(callId, done) { check(await supabase.rpc("client_mark_my_receptionist_call", { p_call_id: callId, p_done: done })); },
    async blockCaller(callId, blocked) { return answer(check(await supabase.rpc("client_block_my_receptionist_caller", { p_call_id: callId, p_blocked: blocked }))); },
    async notes() {
      return rows(check(await supabase.from("client_notes").select("id, body, pinned, source, updated_at").order("pinned", { ascending: false }).order("updated_at", { ascending: false }).limit(500))).map(parseNote);
    },
    async saveNote(input) { check(await supabase.rpc("client_save_my_note", { p_id: input.id, p_body: input.body, p_pinned: input.pinned })); },
    async deleteNote(id) { check(await supabase.rpc("client_delete_my_note", { p_id: id })); },
    async calendar(fromIso, toIso): Promise<CalendarData> {
      const [zone, events] = await Promise.all([
        zoneOf(booking),
        supabase.from("client_calendar_events").select("id, title, starts_at, ends_at, all_day, blocks_booking, source").gt("ends_at", fromIso).lt("starts_at", toIso).order("starts_at", { ascending: true }).limit(500),
      ]);
      return { ...zone, events: rows(check(events)).map(parseEvent).filter((e) => e.endsAtMs > e.startsAtMs), bookings: zone.hasBooking && booking ? await bookingsBetween(booking, fromIso, toIso) : [] };
    },
    async saveEvent(input) {
      check(await supabase.rpc("client_save_my_calendar_event", { p_id: input.id, p_title: input.title, p_starts_at: input.startsAtIso, p_ends_at: input.endsAtIso, p_all_day: input.allDay, p_blocks_booking: input.blocksBooking }));
    },
    async deleteEvent(id) { check(await supabase.rpc("client_delete_my_calendar_event", { p_id: id })); },
    calendarLink: options.calendarFeedUrl ? {
      async since() { return text(check(await supabase.rpc("client_my_calendar_link_since"))) || null; },
      async create() { return `${options.calendarFeedUrl}/${text(check(await supabase.rpc("client_new_my_calendar_link")))}.ics`; },
      async end() { check(await supabase.rpc("client_end_my_calendar_link")); },
    } : null,
  };
}

export function createSummaryGateway(supabase: SupabaseClient, booking: OwnerBookingGateway | null): SummaryGateway {
  return {
    async timeZone() { return (await zoneOf(booking)).timeZone; },
    async load(from, to, timeZone) { return readSummary(check(await supabase.rpc("client_my_summary", { p_from: from, p_to: to, p_timezone: timeZone }))); },
  };
}

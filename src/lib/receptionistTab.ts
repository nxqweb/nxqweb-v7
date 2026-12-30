// The notes and the calendar of the Receptionist tab. Plain functions, no React and no database, so a test can check every rule.
// The calendar is our own. "source" says where an event came from, so a connected Google or Apple calendar can be added later without changing the page.
import { addDaysToDateKey, localDateKey, weekdayOfDateKey, zonedTimeToUtcMs } from "./bookingTime.ts";

export type ClientNote = { id: string; body: string; pinned: boolean; fromCall: boolean; updatedAt: string };
export type CalendarEvent = { id: string; title: string; startsAtMs: number; endsAtMs: number; allDay: boolean; blocksBooking: boolean; source: "client" | "call" | "google" | "apple" | "outlook" };
export type CalendarBooking = { id: string; startsAtMs: number; endsAtMs: number; title: string; who: string; waiting: boolean };
export type CalendarData = { timeZone: string; hasBooking: boolean; events: CalendarEvent[]; bookings: CalendarBooking[] };
export type CalendarEventInput = { id: string | null; title: string; startsAtIso: string; endsAtIso: string; allDay: boolean; blocksBooking: boolean };

export const NOTE_MAX = 2000;
export const EVENT_TITLE_MAX = 120;

export function findNotes(notes: readonly ClientNote[], search: string): ClientNote[] {
  const word = search.trim().toLowerCase();
  return notes.filter((note) => !word || note.body.toLowerCase().includes(word)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

export type CalendarItem = { key: string; kind: "booking" | "waiting" | "busy" | "event"; title: string; detail: string; time: string; startsAtMs: number; event: CalendarEvent | null };
export type CalendarDay = { dateKey: string; label: string; isToday: boolean; items: CalendarItem[] };

export function weekStart(dateKey: string): string { return addDaysToDateKey(dateKey, -((weekdayOfDateKey(dateKey) + 6) % 7)); } // weeks start on Monday
export function dayBounds(dateKey: string, timeZone: string): { startMs: number; endMs: number } {
  // Midnight does not exist on a few clock-change days in a few places; one o'clock does.
  const midnight = (key: string) => zonedTimeToUtcMs(key, "00:00", timeZone) ?? zonedTimeToUtcMs(key, "01:00", timeZone) ?? Date.parse(`${key}T00:00:00Z`);
  return { startMs: midnight(dateKey), endMs: midnight(addDaysToDateKey(dateKey, 1)) };
}
// Only WHEN is known about another calendar, never what.
const SOURCE_TITLES: Partial<Record<CalendarEvent["source"], string>> = { google: "Busy in Google", apple: "Busy in Apple Calendar", outlook: "Busy in Outlook" };
export const isOwnEvent = (event: CalendarEvent) => event.source === "client" || event.source === "call";
const clock = (ms: number, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(ms));

// Seven days from startKey. Something that lasts several days shows on each of them.
export function buildWeek(data: CalendarData, startKey: string, nowMs: number): CalendarDay[] {
  const today = localDateKey(nowMs, data.timeZone);
  return Array.from({ length: 7 }, (_, offset) => {
    const dateKey = addDaysToDateKey(startKey, offset);
    const { startMs, endMs } = dayBounds(dateKey, data.timeZone);
    const inDay = (item: { startsAtMs: number; endsAtMs: number }) => item.startsAtMs < endMs && item.endsAtMs > startMs;
    const when = (item: { startsAtMs: number; endsAtMs: number }) => {
      if (item.startsAtMs <= startMs && item.endsAtMs >= endMs) return "All day";
      return `${item.startsAtMs < startMs ? "until" : clock(item.startsAtMs, data.timeZone)}${item.startsAtMs < startMs ? " " : " to "}${item.endsAtMs > endMs ? "late" : clock(item.endsAtMs, data.timeZone)}`;
    };
    const items: CalendarItem[] = [
      ...data.bookings.filter(inDay).map((b): CalendarItem => ({ key: `b-${b.id}`, kind: b.waiting ? "waiting" : "booking", title: b.title, detail: b.waiting ? `${b.who}, waiting for your answer` : b.who, time: when(b), startsAtMs: b.startsAtMs, event: null })),
      ...data.events.filter(inDay).map((e): CalendarItem => ({ key: `e-${e.id}`, kind: e.source === "call" && !e.blocksBooking ? "waiting" : e.blocksBooking ? "busy" : "event", title: e.title || SOURCE_TITLES[e.source] || (e.blocksBooking ? "Blocked time" : "Event"), detail: e.source === "call" && !e.blocksBooking ? "Call back to confirm" : e.blocksBooking ? "No bookings" : "", time: when(e), startsAtMs: e.startsAtMs, event: e })),
    ].sort((a, b) => a.startsAtMs - b.startsAtMs || a.key.localeCompare(b.key));
    const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${dateKey}T12:00:00Z`));
    return { dateKey, label, isToday: dateKey === today, items };
  });
}

export type EventForm = { id: string | null; title: string; fromDate: string; fromTime: string; toDate: string; toTime: string; allDay: boolean; blocksBooking: boolean };
export const newEventForm = (dateKey: string): EventForm => ({ id: null, title: "", fromDate: dateKey, fromTime: "09:00", toDate: dateKey, toTime: "10:00", allDay: false, blocksBooking: true });
export function formFromEvent(event: CalendarEvent, timeZone: string): EventForm {
  const time = (ms: number) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
  return {
    id: event.id, title: event.title, allDay: event.allDay, blocksBooking: event.blocksBooking, fromDate: localDateKey(event.startsAtMs, timeZone), fromTime: event.allDay ? "09:00" : time(event.startsAtMs),
    toDate: localDateKey(event.allDay ? event.endsAtMs - 1 : event.endsAtMs, timeZone), toTime: event.allDay ? "10:00" : time(event.endsAtMs),
  };
}
// Turns the form into exact moments in the business's own time zone, or says what is wrong.
export function readEventForm(form: EventForm, timeZone: string): { input: CalendarEventInput; problem: "" } | { input: null; problem: string } {
  const no = (problem: string) => ({ input: null, problem }) as const;
  if (form.title.trim().length > EVENT_TITLE_MAX) return no(`The title must be ${EVENT_TITLE_MAX} characters or fewer.`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(form.toDate)) return no("Choose a start day and an end day.");
  const start = form.allDay ? dayBounds(form.fromDate, timeZone).startMs : zonedTimeToUtcMs(form.fromDate, form.fromTime, timeZone);
  const end = form.allDay ? dayBounds(form.toDate, timeZone).endMs : zonedTimeToUtcMs(form.toDate, form.toTime, timeZone);
  if (start === null || end === null) return no("One of those times does not exist that day, because the clocks change. Choose another time.");
  if (end <= start) return no("The end must be after the start.");
  if (end - start > 366 * 86_400_000) return no("An event can last one year at most.");
  return { problem: "", input: { id: form.id, title: form.title.trim(), startsAtIso: new Date(start).toISOString(), endsAtIso: new Date(end).toISOString(), allDay: form.allDay, blocksBooking: form.blocksBooking } };
}

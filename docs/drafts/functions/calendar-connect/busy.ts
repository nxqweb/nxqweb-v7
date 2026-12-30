// Turns a calendar file (iCalendar) into "busy from, busy to" and nothing else: no title, place, guest or note leaves this file. Pure: no network, no environment, no logging.
// The reading of the file format itself, repeating events included, is done by the ical.js library, which is handed in (the server and the tests load it in different ways).
import type ICAL from "ical.js";

export type Busy = { s: string; e: string };
export type Range = { from: number; to: number };
export const MAX_BUSY = 2000;
const MAX_STEPS = 100_000; // repeats walked through in one file, over all events together: about a second of work, and the server stops a call at two
const DAY = 86_400_000;
export class CalendarProblem extends Error { reason: "not_a_calendar" | "too_big"; constructor(reason: "not_a_calendar" | "too_big") { super(reason); this.reason = reason; } }

export function zoneWorks(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
}
const formats = new Map<string, Intl.DateTimeFormat>();
function shown(ms: number, timeZone: string): number {
  let format = formats.get(timeZone);
  if (!format) { format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); formats.set(timeZone, format); }
  const p = Object.fromEntries(format.formatToParts(new Date(ms)).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
}
function wallToMs(wall: number, timeZone: string): number {
  let guess = wall;
  for (let i = 0; i < 3; i += 1) guess -= shown(guess, timeZone) - wall;
  return guess; // in the hour the clocks skip this lands next to it, which is close enough for "busy"
}

// Overlapping and touching times become one, sorted, cut to the days we look at.
export function merge(times: { from: number; to: number }[], range: Range): Busy[] {
  const out: { from: number; to: number }[] = [];
  for (const time of times.map((t) => ({ from: Math.max(t.from, range.from), to: Math.min(t.to, range.to) })).filter((t) => t.to > t.from).sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && time.from <= last.to) last.to = Math.max(last.to, time.to); else out.push({ ...time });
  }
  if (out.length > MAX_BUSY) throw new CalendarProblem("too_big");
  return out.map((t) => ({ s: new Date(t.from).toISOString(), e: new Date(t.to).toISOString() }));
}

type Lib = typeof ICAL;
export function busyFromFile(lib: Lib, text: string, range: Range, homeZone: string): Busy[] {
  if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) throw new CalendarProblem("not_a_calendar");
  let root: InstanceType<Lib["Component"]>;
  try { root = new lib.Component(lib.parse(text.replace(/^\uFEFF/, "").trim()) as unknown as unknown[]); } catch { throw new CalendarProblem("not_a_calendar"); }
  const named = root.getFirstPropertyValue("x-wr-timezone");
  const home = zoneWorks(named) ? named : zoneWorks(homeZone) ? homeZone : "UTC";
  const known = new Map(root.getAllSubcomponents("vtimezone").map((zone) => [String(zone.getFirstPropertyValue("tzid") ?? ""), new lib.Timezone(zone)]));

  // An exact moment. A time zone everybody knows by name uses today's rules; an own one (Outlook's "Pacific Standard Time") uses the rules written in the file; a time with none is the business's clock.
  const exact = (time: InstanceType<Lib["Time"]>, tzid: string): number => {
    const wall = Date.UTC(time.year, time.month - 1, time.day, time.isDate ? 0 : time.hour, time.isDate ? 0 : time.minute, time.isDate ? 0 : time.second);
    if (time.isDate) return wallToMs(wall, home);
    if (time.zone === lib.Timezone.utcTimezone) return wall;
    if (zoneWorks(tzid)) return wallToMs(wall, tzid);
    const own = known.get(tzid);
    if (own) { const copy = time.clone(); copy.zone = own; return wall - copy.utcOffset() * 1000; }
    return wallToMs(wall, home);
  };
  const tzidOf = (item: InstanceType<Lib["Component"]>, name: string) => String(item.getFirstProperty(name)?.getParameter("tzid") ?? "");
  const word = (item: InstanceType<Lib["Component"]>, name: string) => String(item.getFirstPropertyValue(name) ?? "").trim().toUpperCase();
  const isFree = (item: InstanceType<Lib["Component"]>) => word(item, "status") === "CANCELLED" || word(item, "transp") === "TRANSPARENT" || word(item, "x-microsoft-cdo-busystatus") === "FREE";

  const byUid = new Map<string, { main: InstanceType<Lib["Component"]>[]; changed: InstanceType<Lib["Component"]>[] }>();
  root.getAllSubcomponents("vevent").forEach((item, index) => {
    const uid = String(item.getFirstPropertyValue("uid") ?? `no-uid-${index}`);
    const group = byUid.get(uid) ?? { main: [], changed: [] };
    (item.getFirstProperty("recurrence-id") ? group.changed : group.main).push(item);
    byUid.set(uid, group);
  });

  const times: { from: number; to: number }[] = [];
  let steps = 0;
  const add = (item: InstanceType<Lib["Component"]>, start: InstanceType<Lib["Time"]>, end: InstanceType<Lib["Time"]>) => {
    if (isFree(item)) return;
    const zone = tzidOf(item, "dtstart");
    const from = exact(start, zone); const to = exact(end, end.isDate === start.isDate ? (tzidOf(item, "dtend") || zone) : zone);
    if (to > from && to > range.from && from < range.to) times.push({ from, to: Math.min(to, from + 366 * DAY) });
  };
  for (const { main, changed } of byUid.values()) {
    for (const item of main) {
      try {
        const event = new lib.Event(item, { strictExceptions: true, exceptions: changed });
        if (!event.startDate) continue;
        if (!event.isRecurring()) { add(item, event.startDate, event.endDate); continue; }
        const walk = event.iterator();
        // Repeats that were over long before the days we look at are only counted, not worked out: an old daily meeting has thousands. (One that was moved into these days is read further down.)
        const old = range.from - Math.min(Math.max(event.duration.toSeconds() * 1000, 0), 366 * DAY) - 2 * DAY;
        for (let next = walk.next(); next; next = walk.next()) {
          steps += 1;
          if (steps > MAX_STEPS) throw new CalendarProblem("too_big");
          // Two days of slack: "next" is on the event's own clock.
          const day = Date.UTC(next.year, next.month - 1, next.day);
          if (day > range.to + 2 * DAY) break;
          if (day < old) continue;
          const one = event.getOccurrenceDetails(next);
          add(one.item.component, one.startDate, one.endDate);
        }
      } catch (error) { if (error instanceof CalendarProblem) throw error; /* one broken event never hides the others */ }
    }
    // A changed repeat whose main event is not in the file, or that was moved from far away into the days we look at.
    for (const item of changed) { try { const event = new lib.Event(item); if (event.startDate) add(item, event.startDate, event.endDate); } catch { /* same */ } }
  }
  return merge(times, range);
}

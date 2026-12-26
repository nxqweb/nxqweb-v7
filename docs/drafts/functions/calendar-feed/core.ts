// Turns a business's own times into a calendar file (iCalendar, RFC 5545) that Apple Calendar, Google Calendar and Outlook can follow by link. Pure: no network, no environment, no logging.
// It is given times and service names only. A customer's name, number, email or note never reaches this file, so a link that leaks shows when the business is busy and nothing else.
export type FeedEvent = { id: string; startsAt: string; endsAt: string; title: string };

// The secret part of the address: /calendar-feed/<64 letters and digits>.ics
export function tokenFromPath(pathname: string): string | null {
  return /\/([0-9a-f]{64})\.ics$/.exec(pathname)?.[1] ?? null;
}
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
const escapeText = (value: string) => [...value].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").trim().slice(0, 160);
// Lines are at most 75 bytes; longer ones continue on the next line after a space. Cut between characters, never inside one.
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = ""; let used = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (used + size > 74) { out += "\r\n "; used = 1; }
    out += ch; used += size;
  }
  return out;
}

export function eventsFrom(rows: unknown): FeedEvent[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    const start = Date.parse(String(r.starts_at ?? "")); const stop = Date.parse(String(r.ends_at ?? ""));
    if (typeof r.id !== "string" || !/^[0-9a-f-]{8,40}$/i.test(r.id) || !Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) return [];
    return [{ id: r.id, startsAt: new Date(start).toISOString(), endsAt: new Date(stop).toISOString(), title: typeof r.title === "string" && r.title.trim() ? r.title : "Busy" }];
  });
}
export function calendarFile(events: readonly FeedEvent[], madeAt: Date): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Terium//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Appointments", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@terium-calendar`, `DTSTAMP:${stamp(madeAt.toISOString())}`, `DTSTART:${stamp(e.startsAt)}`, `DTEND:${stamp(e.endsAt)}`, `SUMMARY:${escapeText(e.title)}`, "CLASS:PRIVATE", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

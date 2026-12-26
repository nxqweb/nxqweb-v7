// The weekly opening-hours editor: one opening period per weekday, plus extra periods for a day with a break (open again after lunch, for example). The database requires every opening time on a 5-minute mark, so the same rule is checked here before saving.
import type { HoursPeriod } from "./bookingTime";

// (Same names as bookingForm.weekdayNames; kept separate so this file has no runtime imports. A test checks they match.)
export const hoursDayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export type DayDraft = { open: boolean; start: string; end: string };
export const defaultDay: DayDraft = { open: false, start: "09:00", end: "17:00" };

export function hoursToDraft(hours: HoursPeriod[]): { days: DayDraft[]; extras: HoursPeriod[] } {
  const days = Array.from({ length: 7 }, () => ({ ...defaultDay }));
  const extras: HoursPeriod[] = [];
  const seen = new Set<number>();
  [...hours].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)).forEach((h) => {
    if (h.weekday < 0 || h.weekday > 6) return;
    if (!seen.has(h.weekday)) { seen.add(h.weekday); days[h.weekday] = { open: true, start: h.start, end: h.end }; } else extras.push(h);
  });
  return { days, extras };
}

export function draftToHours(days: DayDraft[], extras: HoursPeriod[]): HoursPeriod[] {
  const out: HoursPeriod[] = [];
  days.forEach((d, weekday) => { if (d.open) out.push({ weekday, start: d.start, end: d.end }); });
  return [...out, ...extras.filter((e) => days[e.weekday]?.open)];
}

const clock = /^(\d{2}):(\d{2})$/;
const toMinutes = (time: string) => { const m = clock.exec(time); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
const toClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// "Add a break": the day closes from 12:00 to 13:00 when it is open around noon, otherwise for an hour in the middle. Null when the day is too short for a break.
export function splitForBreak(day: DayDraft): { first: DayDraft; second: { start: string; end: string } } | null {
  const start = toMinutes(day.start); const end = toMinutes(day.end);
  if (!day.open || !(end - start >= 120)) return null;
  const from = start < 720 && end > 780 ? 720 : start + Math.floor((end - start - 60) / 10) * 5;
  return { first: { ...day, end: toClock(from) }, second: { start: toClock(from + 60), end: day.end } };
}

// Returns a plain sentence about the first problem, or an empty string when the hours are fine to save.
export function hoursProblem(days: DayDraft[], extras: HoursPeriod[] = []): string {
  for (let i = 0; i < 7; i += 1) {
    if (!days[i].open) continue;
    const periods = [days[i], ...extras.filter((e) => e.weekday === i)];
    for (const period of periods) { const problem = periodProblem(i, period); if (problem) return problem; }
    const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
    if (sorted.some((p, n) => n > 0 && p.start < sorted[n - 1].end)) return `${hoursDayNames[i]}: the times after the break must start later than the times before it.`;
  }
  return "";
}

function periodProblem(i: number, d: { start: string; end: string }): string {
  const s = clock.exec(d.start); const e = clock.exec(d.end);
  if (!s || !e) return `${hoursDayNames[i]}: choose both an opening time and a closing time.`;
  if (Number(s[1]) > 23 || Number(e[1]) > 23 || Number(s[2]) > 59 || Number(e[2]) > 59) return `${hoursDayNames[i]}: that is not a valid time.`;
  if (Number(s[2]) % 5 !== 0 || Number(e[2]) % 5 !== 0) return `${hoursDayNames[i]}: use times on a 5-minute mark, such as 09:00 or 09:05.`;
  if (!(d.start < d.end)) return `${hoursDayNames[i]}: closing time must be after opening time.`;
  return "";
}

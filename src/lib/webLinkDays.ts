// The daily log: one page per company and day. Rules and words without a clock or a network of their own. Tested in scripts/test-web-link.mjs. Who may read what is decided in the database.
import { countedTo, dayOf, daysBetween, daysWords, onSite, timeWords, type LinkDay, type LinkJob, type LinkSky, type SeenBy } from "./webLink.ts";

export const skyWords: Record<LinkSky, string> = { clear: "Clear", cloudy: "Cloudy", rain: "Rain", storm: "Storm", snow: "Snow or ice", wind: "Strong wind", heat: "Very hot", cold: "Very cold" };
export type DayForm = { sky: string; temperature: string; people: string; done: string; held_up: string; hours_lost: string; visitors: string; hurt: boolean; safety: string; seen_by: SeenBy };
const keys = ["sky", "temperature", "people", "done", "held_up", "hours_lost", "visitors", "hurt", "safety", "seen_by"] as const;
export const dayStart = (page: LinkDay | null, side: string): DayForm => ({
  sky: page?.sky ?? "", temperature: page?.temperature ?? "", people: page?.people === null || page?.people === undefined ? "" : String(page.people), done: page?.done ?? "", held_up: page?.held_up ?? "",
  hours_lost: page?.hours_lost === null || page?.hours_lost === undefined ? "" : String(page.hours_lost), visitors: page?.visitors ?? "", hurt: page?.hurt ?? false, safety: page?.safety ?? "", seen_by: page?.seen_by ?? (side === "runner" ? "own" : "runner"),
});
/** Only what is different from the page as it was, so a colleague's words in another box stay. */
export function dayDetails(page: LinkDay | null, form: DayForm, side: string, handIn: boolean): { details: Record<string, unknown> } | { problem: string } {
  const people = form.people.trim(), hours = form.hours_lost.trim().replace(",", ".");
  if (people && !/^\d{1,4}$/.test(people)) return { problem: "Type the people as a whole number." };
  if (hours && !(/^\d{1,2}(\.\d)?$/.test(hours) && Number(hours) <= 24)) return { problem: "Type the lost hours as a number up to 24, for example 2 or 2.5." };
  if (/[<>]/.test(form.temperature)) return { problem: "Leave < and > out of the temperature." };
  if (handIn && !form.done.trim()) return { problem: "Say what got done, or that nobody was here." };
  if (handIn && form.hurt && !form.safety.trim()) return { problem: "Say in a few words what happened. No names." };
  const now = { ...form, people, hours_lost: hours }, before = dayStart(page, side);
  const details = Object.fromEntries(keys.filter((key) => (typeof now[key] === "string" ? (now[key] as string).trim() !== (before[key] as string).trim() : now[key] !== before[key]) || (!page && key === "seen_by")).map((key) => [key, typeof now[key] === "string" ? (now[key] as string).trim() : now[key]]));
  return { details: page ? { ...details, version: page.version } : details };
}
/** A colleague saved the same page in the meantime. What only one of us wrote is kept; where both wrote, both texts stay, theirs first. */
export function dayMerge(before: LinkDay | null, after: LinkDay, form: DayForm, side: string): DayForm {
  const old = dayStart(before, side), fresh = dayStart(after, side), out = { ...form } as Record<string, unknown>;
  for (const key of keys) {
    if (form[key] === old[key]) out[key] = fresh[key];
    else if (["done", "held_up", "visitors", "safety"].includes(key) && fresh[key] !== old[key] && fresh[key] && !String(form[key]).includes(String(fresh[key]))) out[key] = `${fresh[key]}\n${form[key]}`;
  }
  return out as DayForm;
}
/** What the job knows about a day already, to press instead of typing it again. */
export function dayHints(job: LinkJob, day: string): { people: number; done: string[] } {
  const crews = job.work.filter((w) => w.mine && onSite(w, day));
  const came = job.materials.flatMap((m) => (m.came ?? []).filter((d) => d.mine && dayOf(new Date(d.came_at)) === day).map((d) => `Came: ${m.name}${d.got ? `, ${d.got}` : ""}`));
  return { people: crews.reduce((sum, w) => sum + (w.people ?? 0), 0), done: [...crews.map((w) => w.name), ...came] };
}
export const addLines = (text: string, lines: string[]) => [text.trim(), ...lines.filter((line) => !text.includes(line))].filter(Boolean).join("\n");
export function byDay(pages: LinkDay[]): { day: string; pages: LinkDay[] }[] {
  const days: { day: string; pages: LinkDay[] }[] = [];
  for (const page of pages) { const last = days.at(-1); if (last?.day === page.day) last.pages.push(page); else days.push({ day: page.day, pages: [page] }); }
  return days;
}
/** For the company running the job: partners that had people planned for a day and handed nothing in. Today is not over yet, so it is not asked about. */
export function missingPages(job: LinkJob, pages: LinkDay[], day: string, today: string): string[] {
  if (job.seat.side !== "runner" || day >= today || day > countedTo(job, today)) return [];
  const here = new Set(pages.filter((page) => page.day === day).map((page) => page.company));
  const partners = new Set(job.companies.filter((company) => company.side === "partner" && company.status === "active").map((company) => company.name));
  return [...new Set(job.work.filter((w) => !w.mine && partners.has(w.company) && w.starts_on && w.starts_on <= day && (w.ends_on ?? w.starts_on) >= day && !here.has(w.company)).map((w) => w.company))].sort();
}
/** A page written days later is worth less in an argument, so it says so. */
export function lateWritten(page: Pick<LinkDay, "day" | "signed_at">): string {
  const late = page.signed_at ? daysBetween(page.day, dayOf(new Date(page.signed_at))) : 0;
  return late > 1 ? `Handed in ${daysWords(late)} later` : "";
}
/** Until when a page that was handed in can be opened again, or nothing. */
export function openUntil(page: LinkDay, now: Date): string {
  const end = page.mine && page.signed_at && !page.added.length ? new Date(page.signed_at).getTime() + 3_600_000 : 0;
  return end > now.getTime() ? timeWords(new Date(end).toISOString()) : "";
}
export const hoursWords = (hours: number) => `${hours} hour${hours === 1 ? "" : "s"}`;
/** Shown on a page and at the top of the days on the screen: weather, people, hours that were lost. */
export function dayFacts(page: LinkDay): string[] {
  return [page.sky ? skyWords[page.sky] : "", page.temperature ?? "", page.people === null ? "" : page.people === 1 ? "1 person" : `${page.people} people`, page.hours_lost ? `${hoursWords(page.hours_lost)} lost` : ""].filter(Boolean);
}

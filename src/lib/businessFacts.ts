// "Google and local search": the business details a client confirms once, a check-up of them, and copy-ready text for Google. Pure rules only: no database call and no network.
// Google's rules behind the check-up (Business Profile guidelines, checked 2026-12-22): the real-world name with nothing added, no links and no prices or promotions in the description,
// no opening hours for a business that only works by appointment, and a hidden street address for a business that travels to its customers.
import { cleanHours, hoursForPeople } from "../../supabase/functions/_shared/local-seo.mjs";
import type { HoursPeriod } from "./bookingTime";

export type BusinessFacts = {
  name: string; phone: string; website: string; description: string; serviceArea: string;
  customersVisit: boolean; byAppointment: boolean;
  addressLine: string; city: string; region: string; postal: string; country: string;
  hours: HoursPeriod[];
};
export type BusinessFactsState = { saved: BusinessFacts | null; suggested: BusinessFacts; reviewUrl: string };
export type BusinessFactsApi = { load: () => Promise<BusinessFactsState>; save: (facts: BusinessFacts) => Promise<BusinessFactsState> };

export const emptyFacts: BusinessFacts = { name: "", phone: "", website: "", description: "", serviceArea: "", customersVisit: false, byAppointment: false, addressLine: "", city: "", region: "", postal: "", country: "US", hours: [] };
export const descriptionMax = 750;

const text = (value: unknown, max = 300) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

function factsFromRow(value: unknown): BusinessFacts | null {
  const row = object(value);
  if (!row) return null;
  return {
    name: text(row.name, 100), phone: text(row.phone, 30), website: text(row.website), description: text(row.description, descriptionMax), serviceArea: text(row.service_area, 160),
    customersVisit: row.customers_visit === true, byAppointment: row.by_appointment === true,
    addressLine: text(row.address_line, 200), city: text(row.city, 100), region: text(row.region, 100), postal: text(row.postal, 20), country: text(row.country, 2) || "US", hours: cleanHours(row.hours),
  };
}
export function factsStateFromRow(value: unknown): BusinessFactsState {
  const row = object(value) ?? {};
  const reviewUrl = text(row.review_url, 500);
  return { saved: factsFromRow(row.saved), suggested: factsFromRow(row.suggested) ?? emptyFacts, reviewUrl: /^https:\/\//i.test(reviewUrl) ? reviewUrl : "" };
}
export function factsToRow(facts: BusinessFacts): Record<string, unknown> {
  return {
    name: facts.name, phone: facts.phone, website: facts.website, description: facts.description, service_area: facts.serviceArea, customers_visit: facts.customersVisit, by_appointment: facts.byAppointment,
    address_line: facts.addressLine, city: facts.city, region: facts.region, postal: facts.postal, country: facts.country, hours: facts.hours,
  };
}
// The first thing to fix before saving, in plain words, or "" when it can be saved. The database checks the same rules again.
export function factsProblem(facts: BusinessFacts): string {
  const name = facts.name.trim();
  if (name.length < 2 || name.length > 100) return "Enter your business name (2 to 100 characters).";
  if (Object.values(facts).some((value) => typeof value === "string" && /[<>]/.test(value))) return "Your details cannot contain < or > characters.";
  if (facts.phone.trim() && !/^\+?[0-9 ().-]{7,30}$/.test(facts.phone.trim())) return "Enter the phone number with digits only, for example (555) 010-1234.";
  if (facts.website.trim() && !/^https:\/\/[^\s<>"'`@]+$/i.test(facts.website.trim())) return "The website must start with https://";
  if (facts.description.trim().length > descriptionMax) return `Keep the description to ${descriptionMax} characters or fewer.`;
  if (facts.country.trim() && !/^[a-z]{2}$/i.test(facts.country.trim())) return "The country must be a two-letter code, for example US.";
  return "";
}

// ---- the week editor. A closing time at or before the opening time means "after midnight": Friday 6 PM to 2 AM is kept as Friday 18:00-24:00 plus Saturday 00:00-02:00.
export type Period = { start: string; end: string };
export type Week = Period[][]; // index 0 = Sunday
export const maxPeriodsPerDay = 3;

export function hoursToWeek(hours: HoursPeriod[]): Week {
  const rows = cleanHours(hours);
  const early = (weekday: number) => rows.find((row) => row.weekday === weekday && row.start === "00:00" && row.end < "12:00");
  const carried = new Set<HoursPeriod>();
  const week: Week = Array.from({ length: 7 }, () => []);
  for (const row of rows) {
    const next = row.end === "24:00" && row.start !== "00:00" ? early((row.weekday + 1) % 7) : undefined;
    if (next) carried.add(next);
    week[row.weekday].push({ start: row.start, end: next ? next.end : row.end === "24:00" ? "00:00" : row.end });
  }
  for (const row of carried) week[row.weekday] = week[row.weekday].filter((period) => !(period.start === row.start && period.end === row.end));
  return week;
}
export function weekToHours(week: Week): HoursPeriod[] {
  return cleanHours(week.flatMap((periods, weekday) => periods.flatMap((period) => {
    if (period.end > period.start) return [{ weekday, start: period.start, end: period.end }];
    const late = { weekday, start: period.start, end: "24:00" };
    return period.end === "00:00" ? [late] : [late, { weekday: (weekday + 1) % 7, start: "00:00", end: period.end }];
  })));
}
const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function weekProblem(week: Week): string {
  for (let day = 0; day < 7; day += 1) {
    for (const period of week[day]) {
      if (!/^\d{2}:\d{2}$/.test(period.start) || !/^\d{2}:\d{2}$/.test(period.end)) return `${dayNames[day]}: choose both an opening time and a closing time.`;
      if (period.start === period.end && period.start !== "00:00") return `${dayNames[day]}: opening and closing time are the same. For open all day, use 12:00 AM to 12:00 AM.`;
    }
  }
  const rows = weekToHours(week);
  const clash = rows.find((row, index) => index > 0 && rows[index - 1].weekday === row.weekday && rows[index - 1].end > row.start);
  return clash ? `${dayNames[clash.weekday]}: two opening periods overlap.` : "";
}

// ---- the check-up
export type CheckItem = { key: string; tone: "good" | "fix" | "tip"; title: string; detail: string };
const linkWords = /https?:|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|shop|store|us|co)\b/i;
const promoWords = /[$€£]\s?\d|\b\d+\s?% ?off\b|\b(?:sale|discounts?|coupons?|deals?|cheapest|lowest prices?|free shipping)\b/i;

export function checkFacts(facts: BusinessFacts, reviewUrl: string): CheckItem[] {
  const items: CheckItem[] = [];
  const add = (key: string, tone: CheckItem["tone"], title: string, detail: string) => items.push({ key, tone, title, detail });
  const stuffed = /[|•]|https?:|www\.|\d{3}[ .-]?\d{4}/i.test(facts.name) || (facts.city !== "" && new RegExp(`\\b(?:in|near)\\s+${facts.city.replace(/[^\p{L}\p{N} ]/gu, ".")}`, "iu").test(facts.name));
  if (stuffed) add("name", "fix", "Business name", "Use only your real business name, the way it is on your sign. Google can suspend a profile with extra words, places or phone numbers in the name.");
  else add("name", "good", "Business name", "Make sure it is written the same way on your sign, your website and Google.");
  add("phone", facts.phone ? "good" : "fix", "Phone number", facts.phone ? "Use this same number everywhere." : "Add the number customers should call.");
  add("website", facts.website ? "good" : "fix", "Website", facts.website ? "Google will link to this address." : "Add your website address so Google can link to it.");
  if (facts.byAppointment) add("hours", facts.hours.length ? "tip" : "good", "Opening hours", facts.hours.length ? "You work by appointment only, so leave opening hours empty on Google. We leave them off your website too." : "By appointment only, so no opening hours are needed.");
  else add("hours", facts.hours.length ? "good" : "fix", "Opening hours", facts.hours.length ? "Remember to change them on Google for holidays." : "Add your opening hours. People often check them before they call.");
  if (facts.customersVisit) {
    const complete = Boolean(facts.addressLine && facts.city && facts.region && facts.postal);
    add("place", complete ? "good" : "fix", "Address", complete ? "Customers visit you, so your full address is shown." : "Customers visit you, so add the full address: street, city, state and ZIP.");
  } else add("place", facts.serviceArea ? "good" : "fix", "Service area", facts.serviceArea ? "You travel to customers. On Google, hide your street address and set this area instead." : "You travel to customers, so say which area you serve.");
  if (!facts.description) add("description", "fix", "Description", "Write a few sentences about what you do and who you help.");
  else if (linkWords.test(facts.description)) add("description", "fix", "Description", "Take out web addresses. Google does not allow links in the description.");
  else if (promoWords.test(facts.description)) add("description", "fix", "Description", "Take out prices and offers. Google wants the description to be about your business, not a sale.");
  else if (facts.description.length < 120) add("description", "tip", "Description", `Short but fine. You have ${descriptionMax - facts.description.length} more characters if you want to say more.`);
  else add("description", "good", "Description", "Good length, with no links or offers in it.");
  add("reviews", reviewUrl ? "good" : "fix", "Review link", reviewUrl ? "Your review card and messages are ready on the Get reviews page." : "Save your review link on the Get reviews page, then ask every customer.");
  return items;
}
export function checkSummary(items: CheckItem[]): string {
  const fixes = items.filter((item) => item.tone === "fix").length;
  return fixes === 0 ? "Everything we can check looks good." : fixes === 1 ? "1 thing to fix." : `${fixes} things to fix.`;
}

// ---- text to paste into Google, one block per field. Only what Google should get for this kind of business.
export type CopyBlock = { key: string; label: string; text: string };
export function copyBlocks(facts: BusinessFacts): CopyBlock[] {
  const address = [facts.addressLine, [[facts.city, facts.region].filter(Boolean).join(", "), facts.postal].filter(Boolean).join(" ")].filter(Boolean).join("\n");
  return [
    { key: "name", label: "Business name", text: facts.name },
    { key: "phone", label: "Phone number", text: facts.phone },
    { key: "website", label: "Website", text: facts.website },
    { key: "description", label: "Description", text: facts.description },
    { key: "hours", label: "Opening hours", text: facts.byAppointment ? "" : hoursForPeople(facts.hours).map((row) => `${row.day}: ${row.text}`).join("\n") },
    facts.customersVisit ? { key: "address", label: "Address", text: address } : { key: "area", label: "Service area", text: facts.serviceArea },
  ].filter((block) => block.text !== "");
}
export function friendlyFactsError(message: string | null | undefined): string {
  const value = String(message ?? "");
  if (/Client workspace not found/i.test(value)) return "We could not find your workspace. Please sign in again.";
  if (/^(?:Enter |Keep |The website|The country|Your details|One of the address|Each opening|Opening )/.test(value)) return value.slice(0, 200);
  return "We could not save that right now. Nothing was changed. Please try again in a moment.";
}

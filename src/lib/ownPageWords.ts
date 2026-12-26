// The client's own words for service, town and location pages after the setup (draft 75). Pure rules; the database calls are in ownPageWordsCalls.ts.
import { withSavedWords } from "../../supabase/functions/_shared/extra-pages.mjs";
import { planHasServicePages, serviceDetailsFromText, serviceDetailsToText } from "../../supabase/functions/_shared/service-pages.mjs";
import { planHasTownPages } from "../../supabase/functions/_shared/town-pages.mjs";
import { cleanHours } from "../../supabase/functions/_shared/local-seo.mjs";
import type { HoursPeriod } from "./bookingTime";

export const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
export const words = (value: unknown) => (typeof value === "string" ? value : "");

export type PageWords = { live: boolean; hasServices: boolean; hasTowns: boolean; services: string[]; serviceText: string; townText: string };
export function pageWordsFromRow(value: unknown): PageWords {
  const row = record(value);
  const plan = withSavedWords(record(row.plan), Array.isArray(row.saved) ? row.saved : []);
  const many = plan.website_template === "business-v2";
  const text = (list: unknown, key: string) => serviceDetailsToText(Object.fromEntries((Array.isArray(list) ? list : []).map(record).map((entry) => [words(entry[key]), words(entry.text)])));
  return {
    live: row.live === true, hasServices: many && planHasServicePages(plan.product_tier_key), hasTowns: many && planHasTownPages(plan.product_tier_key),
    services: (Array.isArray(plan.services) ? plan.services : []).map((name) => words(name).trim()).filter(Boolean),
    serviceText: text(plan.service_details, "service"), townText: text(plan.town_details, "town"),
  };
}

// Only what really changed is sent. A name that is gone, or whose box is empty now, is sent as empty: no page for it any more.
export type PageWordsChange = { kind: "service" | "town"; name: string; words: string };
export function changedWords(kind: "service" | "town", before: string, after: string): PageWordsChange[] {
  const byName = (text: string) => new Map(Object.entries(serviceDetailsFromText(text)).map(([name, value]) => [name.toLowerCase(), { name, value: value.trim() }]));
  const [old, now] = [byName(before), byName(after)];
  return [
    ...[...old].filter(([key]) => !now.has(key)).map(([, entry]) => ({ kind, name: entry.name, words: "" })),
    ...[...now].filter(([key, entry]) => old.get(key)?.value !== entry.value).map(([, entry]) => ({ kind, name: entry.name, words: entry.value })),
  ];
}

export type LocationPage = { id: string; status: string; display_name: string; city: string; seo_slug: string; phone: string; address_line1: string; structured_data: { page: { words: string; hours: HoursPeriod[]; by_appointment: boolean; customers_visit: boolean } } };
export function locationPagesFromRow(value: unknown): { live: boolean; locations: LocationPage[] } {
  const row = record(value);
  return { live: row.live === true, locations: (Array.isArray(row.locations) ? row.locations : []).map(record).map((item) => {
    const page = record(record(item.structured_data).page);
    return { id: words(item.id), status: words(item.status), display_name: words(item.display_name), city: words(item.city), seo_slug: words(item.seo_slug), phone: words(item.phone), address_line1: words(item.address_line1),
      structured_data: { page: { words: words(page.words), hours: cleanHours(page.hours), by_appointment: page.by_appointment === true, customers_visit: page.customers_visit === true } } };
  }) };
}
// The database explains its own rules in plain sentences. Anything else (a network or server message) is not for a client's eyes.
const ownWords = /^(Keep the text|The text cannot|Leave web addresses|Your account is|Your website has|Your plan does|This service is|You can describe|Enter |The street address|This location was|Opening |Each opening|You can have)/;
export function friendly(message: string | null | undefined) {
  return message && ownWords.test(message) ? message : "This could not be saved right now. Nothing was changed. Please try again.";
}

declare module "*/town-pages.mjs" {
  export const TOWN_DETAILS_LABEL: string;
  export const MAX_TOWN_PAGES: number;
  export function planHasTownPages(tierKey: unknown): boolean;
  export function townDetailsReportText(text: unknown): string;
  export function wordsVerdicts(entries: { name: string; text: string }[]): ("" | "empty" | "short" | { like: string })[];
}
declare module "*/extra-pages.mjs" {
  export function withSavedWords(plan: Record<string, unknown>, saved: unknown[]): Record<string, unknown>;
}
declare module "*/location-page.mjs" {
  export function locationVerdicts<T>(locations: T[]): { location: T; why: "" | "only_one" | "no_place" | "nothing_own" | { like: string } }[];
}
declare module "*/seo-advice.mjs" {
  export function savedAdvice(metadata: unknown): { key: string; title: string; text: string; href: string; action: string }[];
}

declare module "*/town-pages.mjs" {
  export const TOWN_DETAILS_LABEL: string;
  export const MAX_TOWN_PAGES: number;
  export function planHasTownPages(tierKey: unknown): boolean;
  export function townDetailsReportText(text: unknown): string;
  export function wordsVerdicts(entries: { name: string; text: string }[]): ("" | "empty" | "short" | { like: string })[];
}

declare module "*/service-pages.mjs" {
  export const SERVICE_DETAILS_LABEL: string;
  export const MAX_DETAIL_TEXT: number;
  export const MIN_DETAIL_WORDS: number;
  export function wordCount(value: unknown): number;
  export function enoughForPage(text: unknown): boolean;
  export function planHasServicePages(tierKey: unknown): boolean;
  export function serviceDetailsFromText(text: unknown): Record<string, string>;
  export function serviceDetailsToText(details: Record<string, string>): string;
  export function serviceDetailsReportText(text: unknown, services: string[]): string;
}

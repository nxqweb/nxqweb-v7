declare module "*/reviews.mjs" {
  export const REVIEWS_LABEL: string;
  export const COLON_STAND_IN: string;
  export function reviewsReportText(raw: unknown): string;
  export function parseReviews(text: unknown): { quote: string; name: string; detail?: string }[];
  export function reviewsConfigExtra(value: unknown): { reviews?: { title: string; items: { quote: string; name: string; detail?: string }[] } };
}

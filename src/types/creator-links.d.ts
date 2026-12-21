declare module "*/creator-links.mjs" {
  export const CREATOR_LINKS_LABEL: string;
  export const COLON_STAND_IN: string;
  export function creatorLinksReportText(raw: unknown): string;
  export function parseCreatorLinks(text: unknown): { label: string; url: string; kind: string }[];
  export function creatorLinksConfigExtra(value: unknown): { creatorLinks?: { title: string; items: { label: string; url: string; kind: string }[] } };
}

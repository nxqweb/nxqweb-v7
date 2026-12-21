// The website builder's own rules, shared with the live preview in the setup wizard (src/lib/sitePreview.ts).
declare module "*/multi-page.mjs" {
  export function choosePages(planPageNames: unknown, tierKey: unknown): string[];
  export function stripDisabledLinks(html: string, ids: string[], pageId: string): { html: string };
}
declare module "*/page-plan.mjs" {
  export function suggestedPages(services: string[], businessType: string): string[];
}
declare module "*/page-copy.mjs" {
  export function pageCopyFor(input: { businessType?: string; industry?: string }): Record<string, string>;
  export function pageCopyConfigExtra(value: unknown): { pageCopy?: Record<string, string> };
  export function applyPageCopyToHtml(html: string, pageId: string, pageCopy: unknown): { html: string };
}
declare module "*/site-options.mjs" {
  export function themeKeyFromLabel(label: unknown): string;
  export function colourModeForBackground(mode: string, backgroundLabel: unknown): string;
  export function themeKeyFromStyle(styleDirection: unknown): string;
  export function resolveColourMode(mode: unknown, themeKey?: string): string;
}

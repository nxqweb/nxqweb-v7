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
  export function normalizePageCopy(value: unknown): Record<string, string>;
  export function pageCopyConfigExtra(value: unknown): { pageCopy?: Record<string, string> };
  export function applyPageCopyToHtml(html: string, pageId: string, pageCopy: unknown): { html: string };
}
declare module "*/design-mixer.mjs" {
  export type DesignField = "logo_size" | "opening" | "services" | "fonts" | "corners";
  export type SiteDesign = Record<DesignField, string> & { sections: string[]; brand_color: string; scene?: string; recipe?: import("*/site-background.mjs").Recipe };
  type Choice = { value: string; label: string; hint: string };
  export const EMPTY_DESIGN: SiteDesign;
  export const LOGO_SPOTS: readonly string[];
  export function brandPalette(value: unknown): { dark: Record<string, string>; light: Record<string, string> } | null;
  export const LOGO_SPOT_CHOICES: readonly Choice[];
  export const DESIGN_FIELDS: Record<DesignField, { report: string; title: string; options: Choice[] }>;
  export const SCENE_CHOICES: readonly (Choice & { mode: "light" | "dark" })[];
  export const SECTION_CHOICES: readonly { value: string; label: string }[];
  export const DEFAULT_SECTIONS: readonly string[];
  export const DESIGN_REPORT_LABELS: readonly string[];
  export function normalizeDesign(value: unknown): SiteDesign;
  export function normalizeBrandColor(value: unknown): string;
  export function designReportLines(design: unknown): string[];
  export function designFromReport(read: (label: string) => string): SiteDesign;
  export function isMixerReport(read: (label: string) => string): boolean;
  export function finishDesign<T extends { color_mode: string; logo_spot: string; site_style: string; design: SiteDesign; mixer?: boolean }>(options: T, who: { businessName?: string; businessType?: string }): Omit<T, "mixer">;
  export function applyDesign(html: string, options: { logo_spot: string; design: SiteDesign }, pageId: string): string;
}
declare module "*/scenes/engine.js" {
  export type Scene = { main: string };
  type Logo = { picture: ImageData; tones: number };
  export function logoFromImage(page: Document, image: HTMLImageElement): Logo | null;
  export function logoFromLetter(page: Document, name: string, font?: string): Logo;
  export function startScene(canvas: HTMLCanvasElement, options: { scene: Scene; logo: Logo; stage?: () => Element | null; tint?: string; view?: Window; size?: () => number[]; quality?: number }): { refresh: () => void; stop: () => void } | null;
}
declare module "*/site-options.mjs" {
  type SiteOptions = { color_mode: string; theme_key: string; seo: boolean; smooth_scroll: boolean; logo_spot: string; site_style: string; scroll_effects: string; site_languages: readonly string[]; design: import("*/design-mixer.mjs").SiteDesign };
  export const SITE_THEME_KEYS: readonly string[];
  export const DEFAULT_SITE_OPTIONS: SiteOptions;
  export function normalizeSiteOptions(value: unknown): SiteOptions;
  export function themeKeyFromLabel(label: unknown): string;
  export function colourModeForBackground(mode: string, backgroundLabel: unknown): string;
  export function themeKeyFromStyle(styleDirection: unknown): string;
  export function resolveColourMode(mode: unknown, themeKey?: string): string;
}

declare module "*/site-background.mjs" {
  export type Recipe = { ground: string; finish: string; shape: string; way: string; logo: string; mode: "light" | "dark"; colors: string[] } & Record<"seed" | "angle" | "size" | "speed" | "light" | "contrast" | "amount" | "big" | "many" | "pop" | "solid" | "soft" | "turn", number>;
  export function normalizeRecipe(value: unknown): Recipe | null;
  export function recipeFor(who: { businessName?: string; businessType?: string }, attempt?: number): Recipe;
}

declare module "*/site-sections.mjs" {
  export type SiteSection = { kind: string; look: string; tone: string; page: string; after: string; title: string; intro?: string; [field: string]: unknown };
  export function normalizeSections(value: unknown): SiteSection[];
  export function applySections(html: string, pageId: string, sections: unknown): string;
}

declare module "*/design-parts.mjs" {
  export const LIMITS: Readonly<Record<"words" | "likes" | "answer" | "change" | "questions" | "designs" | "ideas" | "idea_rounds" | "rounds" | "tries" | "calls", number>>;
  export function planSections(design: { sections: import("*/site-sections.mjs").SiteSection[]; copy: Record<string, unknown> }, pages?: string[] | null): import("*/site-sections.mjs").SiteSection[];
  export function siteOptionsFrom(design: { look: Record<string, unknown> }): { color_mode: string; logo_spot: string; site_style: string; design: import("*/design-mixer.mjs").SiteDesign };
}
// The second try for a login that is a moment too new, shared with the server functions (src/lib/supabaseClient.ts).
declare module "*/patient-fetch.mjs" {
  export function patientFetch(send?: typeof fetch, wait?: (ms: number) => Promise<unknown>): typeof fetch;
}

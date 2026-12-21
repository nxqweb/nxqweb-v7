// The website options a client picks in their "Request your website" brief (colour mode, SEO on/off, smooth scrolling), as they travel through the build:
// signed setup report -> prepare-build-plan (plan.site_options) -> build-business-website (site.config.js). Pure functions, no network.
// The label text must match src/lib/websiteBrief.ts (scripts/test-site-options.mjs fails if it drifts).

import { LANGUAGES, normalizeLanguage, normalizeLanguageList } from "./site-languages.mjs";
export const COLOUR_MODES = ["recommend", "dark", "light", "both"];

const LABEL_TO_MODE = new Map([
  ["nxqx recommends", "recommend"],
  ["nxq recommends", "recommend"],
  ["dark", "dark"],
  ["light", "light"],
  ["both (visitors can switch)", "both"],
  ["both", "both"],
]);

// Where the client's logo goes (src/lib/websiteBrief.ts logoSpotOptions has the same labels; scripts/test-site-options.mjs fails if they drift).
export const LOGO_SPOTS = ["header_panel", "header", "behind", "centered"];
const LABEL_TO_LOGO_SPOT = new Map([
  ["top bar and a big logo panel", "header_panel"],
  ["top bar only", "header"],
  ["big and faded behind the headline", "behind"],
  ["centered above the headline", "centered"],
]);

// The overall site style (src/lib/websiteBrief.ts siteStyleOptions has the same labels; scripts/test-site-options.mjs fails if they drift). "modern" is the look every site had before.
export const SITE_STYLES = ["modern", "signature"];
const LABEL_TO_SITE_STYLE = new Map([
  ["clean and modern", "modern"],
  ["elegant and centered", "signature"],
]);

// Scroll effects (labels match src/lib/websiteBrief.ts scrollEffectsOptions). "off" is the look every site had before.
export const SCROLL_EFFECTS = ["off", "gentle"];
const LABEL_TO_SCROLL_EFFECTS = new Map([
  ["no scroll effects", "off"],
  ["gentle reveal", "gentle"],
]);

// Website languages (labels match src/lib/websiteBrief.ts siteLanguagesOptions): the client's list, the first is the default. ["en"] is the one-language site every client had before.
// Only the CHOICE is carried so far: the builder does not yet write per-language copies, so it does not turn on the template's switcher (a test guards that).
const LANGUAGE_NAME_TO_CODE = new Map(Object.entries(LANGUAGES).flatMap(([code, v]) => [[v.name.toLowerCase(), code], [v.native.toLowerCase(), code]]));
export function languagesFromReportText(text) {
  const codes = String(text ?? "").slice(0, 200).split(/[,;]/).map((part) => LANGUAGE_NAME_TO_CODE.get(part.trim().toLowerCase()) ?? "").filter(Boolean);
  return normalizeLanguageList(codes);
}

// The color theme the client tapped (labels match src/lib/websiteBrief.ts colourThemeOptions), as the CLOSEST ready-made look the templates have. "" means no choice, or no close match
// ("Bold black and red"): then the plan's own look is used and the team reads the client's choice in the report. The portal's live preview uses this same table, so it shows what gets built.
export const SITE_THEME_KEYS = ["midnight_blue", "charcoal_gold", "forest_emerald", "royal_violet"];
const LABEL_TO_THEME_KEY = new Map([
  ["classic navy and gold", "midnight_blue"],
  ["warm earth", "charcoal_gold"],
  ["fresh green", "forest_emerald"],
  ["soft pastel", "royal_violet"],
  ["ocean blue", "midnight_blue"],
]);
export function themeKeyFromLabel(label) {
  return LABEL_TO_THEME_KEY.get(String(label ?? "").trim().toLowerCase()) ?? "";
}

// A client who leaves the light/dark choice to us but taps a white or cream background is asking for a light site. An explicit light, dark or both choice always wins.
const LIGHT_BACKGROUNDS = new Set(["clean white", "soft cream"]);
export function colourModeForBackground(mode, backgroundLabel) {
  return mode === "recommend" && LIGHT_BACKGROUNDS.has(String(backgroundLabel ?? "").trim().toLowerCase()) ? "light" : mode;
}

export const DEFAULT_SITE_OPTIONS = Object.freeze({ color_mode: "recommend", theme_key: "", seo: true, smooth_scroll: true, logo_spot: "header_panel", site_style: "modern", scroll_effects: "off", site_languages: Object.freeze(["en"]) });

function yesNo(value, fallback) {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!text) return fallback;
  return !(text === "no" || text === "off" || text === "false");
}

// read(label) returns the saved report text for that label ("" when missing). An old report without the new lines gets the defaults.
export function siteOptionsFromReport(read) {
  const modeText = String(read("Website colour mode") ?? "").trim().toLowerCase();
  return {
    color_mode: colourModeForBackground(LABEL_TO_MODE.get(modeText) ?? DEFAULT_SITE_OPTIONS.color_mode, read("Website background")),
    theme_key: themeKeyFromLabel(read("Website colour theme")),
    seo: yesNo(read("Search-engine setup (SEO)"), DEFAULT_SITE_OPTIONS.seo),
    smooth_scroll: yesNo(read("Smooth scrolling"), DEFAULT_SITE_OPTIONS.smooth_scroll),
    logo_spot: LABEL_TO_LOGO_SPOT.get(String(read("Logo spot") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.logo_spot,
    site_style: LABEL_TO_SITE_STYLE.get(String(read("Website style") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.site_style,
    scroll_effects: LABEL_TO_SCROLL_EFFECTS.get(String(read("Scroll effects") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.scroll_effects,
    site_languages: languagesFromReportText(read("Website languages")),
  };
}

// Anything stored in a build plan is untrusted until it is normalized here.
export function normalizeSiteOptions(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    color_mode: COLOUR_MODES.includes(source.color_mode) ? source.color_mode : DEFAULT_SITE_OPTIONS.color_mode,
    theme_key: SITE_THEME_KEYS.includes(source.theme_key) ? source.theme_key : DEFAULT_SITE_OPTIONS.theme_key,
    seo: typeof source.seo === "boolean" ? source.seo : DEFAULT_SITE_OPTIONS.seo,
    smooth_scroll: typeof source.smooth_scroll === "boolean" ? source.smooth_scroll : DEFAULT_SITE_OPTIONS.smooth_scroll,
    logo_spot: LOGO_SPOTS.includes(source.logo_spot) ? source.logo_spot : DEFAULT_SITE_OPTIONS.logo_spot,
    site_style: SITE_STYLES.includes(source.site_style) ? source.site_style : DEFAULT_SITE_OPTIONS.site_style,
    scroll_effects: SCROLL_EFFECTS.includes(source.scroll_effects) ? source.scroll_effects : DEFAULT_SITE_OPTIONS.scroll_effects,
    site_languages: normalizeLanguageList(Array.isArray(source.site_languages) ? source.site_languages : []),
  };
}

// "NXQX recommends" builds the look the template has had from the start (dark) until a smarter choice exists.
export function resolveColourMode(mode) {
  return mode === "light" || mode === "both" ? mode : "dark";
}

// Options that must be visible WITHOUT running any script are written into the page itself when it is built:
//  - SEO off: a static noindex tag (the template also adds one at run time, but a crawler that does not run scripts must see it too);
//  - Light only: data-mode="light" on <html> and the light browser theme colour, so the first paint is already light (no dark flash).
// "Both" is decided in the visitor's browser (their system setting and saved choice); no inline script is possible under the site's content security policy.
// Each change needs its anchor text to exist exactly once; if the template changes and an anchor is missing, the page is left untouched rather than guessed at.
const VIEWPORT = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
const HTML_TAG = '<html lang="en">';
const THEME_COLOR = '<meta name="theme-color" content="#070b12" />';
const once = (html, needle) => html.split(needle).length === 2;

export function applyStaticOptions(html, options) {
  if (typeof html !== "string") return html;
  const opts = normalizeSiteOptions(options);
  let out = html;
  if (!opts.seo && !/name="robots"/i.test(out) && once(out, VIEWPORT)) {
    out = out.replace(VIEWPORT, `${VIEWPORT}\n    <meta name="robots" content="noindex, nofollow" />`);
  }
  if (resolveColourMode(opts.color_mode) === "light" && once(out, HTML_TAG) && once(out, THEME_COLOR)) {
    out = out.replace(HTML_TAG, '<html lang="en" data-mode="light">').replace(THEME_COLOR, '<meta name="theme-color" content="#f5f6fa" />');
  }
  return out;
}

// The builder moves templates around as base64 text (the GitHub contents API); this applies the options to such a file.
export function applyStaticOptionsToBase64(base64, options) {
  const binary = atob(String(base64).replace(/\s/g, ""));
  const text = new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
  const changed = applyStaticOptions(text, options);
  if (changed === text) return base64;
  const bytes = new TextEncoder().encode(changed);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

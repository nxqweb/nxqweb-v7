// The pages next to a client's main site (privacy, terms, accessibility, "page not found" and one page per location), dressed in the client's own look instead of one fixed dark look.
// The layout is templates/*/pages.css, the look comes from the same plan options as the main pages (site-options.mjs, design-mixer.mjs). Pure functions, no network.
// Used by build-business-website (the four saved pages) and build-business-location-pages (location pages).
import { applyDesign } from "./design-mixer.mjs";
import { applyStaticOptions, normalizeSiteOptions, SITE_THEME_KEYS } from "./site-options.mjs";
import { TEMPLATES, templateFor } from "./multi-page.mjs";

export const PLAIN_PAGES = Object.freeze(["404.html", "privacy.html", "terms.html", "accessibility.html"]);
export const PLAIN_SHARED = Object.freeze(["pages.css", "pages.js"]);

const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const flat = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
const firstLetter = (name) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "N").toUpperCase();

// The same look build-business-website works out for the main pages (scripts/test-plain-pages.mjs runs the builder's own code next to this and fails if they drift).
export function lookFromPlan(buildPlan) {
  const plan = record(buildPlan);
  const options = normalizeSiteOptions(plan.site_options);
  const checked = record(plan.ai_enrichment);
  const enriched = checked.status === "validated" && checked.deterministic_safety_merge === true && checked.schema_version === "nxq-business-build-plan-v1";
  const planned = enriched ? flat(record(plan.design_strategy).theme_key).toLowerCase() : "";
  return { options: { ...options, theme_key: options.theme_key || (SITE_THEME_KEYS.includes(planned) ? planned : "midnight_blue") }, multiPage: templateFor(plan) === TEMPLATES.v2 };
}

// options: the builder's page options (theme_key already decided). A page whose anchors are missing keeps what it had: never a guess, never a failed build.
// The design mixer (design.css and the names it needs on <html>) exists only on the multi-page template, exactly as on the main pages.
export function dressPlainPage(html, { businessName, options, multiPage }) {
  if (typeof html !== "string") return html;
  const name = flat(businessName);
  let out = applyStaticOptions(html, options);
  if (multiPage) {
    out = applyDesign(out, options, "plain")
      .replace(/<html lang="en"([^>]*)>/, (_all, names) => `<html lang="en"${names} data-style="${normalizeSiteOptions(options).site_style}">`)
      .replace('    <link rel="stylesheet" href="/pages.css" />', '    <link rel="stylesheet" href="/design.css" />\n    <link rel="stylesheet" href="/pages.css" />');
    if (options?.design?.scene) out = out.replace('    <link rel="stylesheet" href="/pages.css" />', '    <link rel="stylesheet" href="/pages.css" />\n    <link rel="stylesheet" href="/scenes/scene.css" />');
  }
  if (!name) return out;
  return out
    .replace(/<title>([^<]*)<\/title>/, (_all, title) => `<title>${title} | ${escapeHtml(name)}</title>`)
    .replace(/(id="brand-mark"[^>]*>)[^<]*/, (_all, open) => open + escapeHtml(firstLetter(name)))
    .replace(/(id="(?:brand|footer)-name">)[^<]*/g, (_all, open) => open + escapeHtml(name));
}

// A client's own legal wording always wins. `standard` is the template page, `existing` is what the client's site has today (null when it has none).
// Same words, or no page yet: the template page. Other words: their words inside the template page. A page that cannot be read as one plain <main>: null, and the builder leaves that file alone.
const MAIN = /(<main\b[^>]*>)([\s\S]*?)(<\/main>)/gi;
const wordsOf = (inner) => flat(inner.replace(/<a href="\/">← Home<\/a>/g, "").replace(/<[^>]+>/g, " "));
export function keepOwnWords(standard, existing) {
  if (typeof existing !== "string" || !existing.trim()) return { html: standard, kept: false };
  const theirs = [...existing.matchAll(MAIN)];
  const ours = [...standard.matchAll(MAIN)];
  if (theirs.length !== 1 || ours.length !== 1) return null;
  const inner = theirs[0][2];
  if (wordsOf(inner) === wordsOf(ours[0][2])) return { html: standard, kept: false };
  if (/<(?:script|style|iframe|form)\b/i.test(inner)) return null;
  const words = inner.replace(/<a href="\/">← Home<\/a>/g, "").replace(/class="note"/g, 'class="plain-note"').replace(/class="btn"/g, 'class="primary-button"');
  return { html: standard.replace(ours[0][0], () => ours[0][1] + words + ours[0][3]), kept: true };
}

const decode = (base64) => new TextDecoder().decode(Uint8Array.from(atob(String(base64).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
// The builder moves files around as base64 (the GitHub contents API). Returns null when the client's own page must be left alone.
export function plainPageBase64(standard, existing, facts) {
  const page = keepOwnWords(decode(standard), existing === null ? null : decode(existing));
  if (!page) return null;
  let out = "";
  for (const byte of new TextEncoder().encode(dressPlainPage(page.html, facts))) out += String.fromCharCode(byte);
  return { base64: btoa(out), kept: page.kept };
}

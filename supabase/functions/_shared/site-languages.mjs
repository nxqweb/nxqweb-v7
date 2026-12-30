// Language helpers for multi-language sites (design: docs/W1_LANGUAGES_DESIGN.md, 2026-12-09). NOT wired into any template or function yet. Pure: no network.
// A site has one default language and at most two more. Each language lives under its own path (/es/...), the default at the root, so search engines can index each.

export const LANGUAGES = Object.freeze({
  en: { name: "English", native: "English", dir: "ltr" },
  es: { name: "Spanish", native: "Español", dir: "ltr" },
  pt: { name: "Portuguese", native: "Português", dir: "ltr" },
  fr: { name: "French", native: "Français", dir: "ltr" },
  de: { name: "German", native: "Deutsch", dir: "ltr" },
  ja: { name: "Japanese", native: "日本語", dir: "ltr" },
  zh: { name: "Chinese", native: "中文", dir: "ltr" },
  ko: { name: "Korean", native: "한국어", dir: "ltr" },
  ar: { name: "Arabic", native: "العربية", dir: "rtl" },
  ru: { name: "Russian", native: "Русский", dir: "ltr" },
  hi: { name: "Hindi", native: "हिन्दी", dir: "ltr" },
});
export const MAX_SITE_LANGUAGES = 3;

// "es-MX", "ES", " pt_BR " -> "es" / "es" / "pt"; anything we do not support -> "".
export function normalizeLanguage(value) {
  const base = String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return Object.hasOwn(LANGUAGES, base) ? base : "";
}

// The client's chosen languages: supported only, no repeats, at most three, the first one is the default. Never empty (falls back to English).
export function normalizeLanguageList(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const code = normalizeLanguage(item);
    if (code && !out.includes(code)) out.push(code);
    if (out.length === MAX_SITE_LANGUAGES) break;
  }
  return out.length ? out : ["en"];
}

// What to SUGGEST to a first-time visitor from their browser's Accept-Language header (or navigator.languages joined). Only ever a suggestion: the page keeps its default until the visitor picks.
// Returns one of `available`, or the first available (the default) when nothing matches.
export function suggestLanguage(acceptLanguage, available) {
  const have = normalizeLanguageList(available);
  const ranked = String(acceptLanguage ?? "").slice(0, 300).split(",").map((part, index) => {
    const [tag, ...params] = part.trim().split(";");
    const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/i.exec(p)).find(Boolean);
    const weight = q ? Number(q[1]) : 1;
    return { code: normalizeLanguage(tag), weight: Number.isFinite(weight) ? weight : 0, index };
  }).filter((x) => x.code && x.weight > 0).sort((a, b) => b.weight - a.weight || a.index - b.index);
  const hit = ranked.find((x) => have.includes(x.code));
  return hit ? hit.code : have[0];
}

// "/about.html" in Spanish -> "/es/about.html"; the default language stays at the root.
export function languagePath(pagePath, code, defaultCode) {
  const lang = normalizeLanguage(code);
  const path = `/${String(pagePath ?? "").replace(/^\/+/, "").replace(/\.\.+/g, "")}`;
  return !lang || lang === normalizeLanguage(defaultCode) ? path : `/${lang}${path}`;
}

// The <link rel="alternate" hreflang> lines for one page: one per language plus x-default. `origin` must be a plain https origin; anything else gives no tags.
export function hreflangTags(origin, pagePath, languages) {
  let base;
  try { const u = new URL(String(origin)); if (u.protocol !== "https:" || u.username || u.password || u.pathname !== "/" || u.search || u.hash) return []; base = u.origin; } catch { return []; }
  const list = normalizeLanguageList(languages);
  const tags = list.map((code) => `<link rel="alternate" hreflang="${code}" href="${base}${languagePath(pagePath, code, list[0])}" />`);
  tags.push(`<link rel="alternate" hreflang="x-default" href="${base}${languagePath(pagePath, list[0], list[0])}" />`);
  return tags;
}

// The attributes for <html>: the page's language and its reading direction.
export function htmlAttributes(code) {
  const lang = normalizeLanguage(code) || "en";
  return `lang="${lang}" dir="${LANGUAGES[lang].dir}"`;
}

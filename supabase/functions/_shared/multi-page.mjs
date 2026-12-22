// Builder-side rules for the PARKED multi-page template templates/business-v2 (docs/MULTI_PAGE_TEMPLATE_PLAN.md, 2026-12-03).
// Pure functions: no network, no environment, no logging. The builder uses them through the parked patch docs/drafts/function-patches/build-business-website.multi-page.patch; nothing calls this file yet.
// What it decides: which pages a client gets (from the planner's page names and the plan's tier), which files to copy, each page's own title and description for the saved HTML, which menu links to remove
// from the saved HTML (a crawler does not run the template's script, which would hide them), and the sitemap. Every value is validated here; nothing from a config is ever used as a file name.
import { applyStaticSeo } from "./static-seo.mjs";
import { VISIT_ANCHOR, visitSectionHtml } from "./local-seo.mjs";

// The file of each page is fixed here and in the template's app.js (a test keeps the two equal). Order is the menu order.
export const PAGE_FILES = Object.freeze({ home: "index.html", services: "services.html", about: "about.html", contact: "contact.html" });
export const PAGE_LABELS = Object.freeze({ home: "Home", services: "Services", about: "About", contact: "Contact" });
export const ALWAYS_ON = Object.freeze(["home", "contact"]);
// Least important first: when a plan allows fewer pages than the planner suggested, About goes before Services (Home and Contact never go).
export const DROP_ORDER = Object.freeze(["about", "services"]);
// How many of the pages that exist today each tier gets (owner-confirmed proposal 2026-12-03: Starter 3, Growth 5, Intelligence 6; only four page types exist so far, so the larger numbers mean "all four").
// The database page limits (5, 12, 25) are ceilings for the planner, not what a plan promises. An unknown tier gets the Starter set (the safe side).
export const TIER_PAGE_CAPS = Object.freeze({ starter: 3, growth: 5, intelligence: 6, enterprise: 99 });

export const TEMPLATES = Object.freeze({ v1: "business-v1", v2: "business-v2" });
// "_headers" travels with the shared files so the client site always serves the template's current security headers (they allow the Cloudflare verification script the contact form needs).
export const SHARED_FILES = Object.freeze(["_headers", "app.js", "styles.css", "design.css", "lead-form.js", "analytics.js", "assistant.js"]);

const NAME_TO_ID = Object.freeze({ home: "home", services: "services", service: "services", about: "about", "about us": "about", contact: "contact", "contact us": "contact" });
const flat = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

// Existing clients stay on v1. Only a plan that says exactly "business-v2" gets the multi-page template.
export function templateFor(buildPlan) {
  const plan = buildPlan && typeof buildPlan === "object" ? buildPlan : {};
  return plan.website_template === TEMPLATES.v2 ? TEMPLATES.v2 : TEMPLATES.v1;
}

export function tierCap(tierKey) {
  const key = flat(tierKey).toLowerCase();
  return Object.hasOwn(TIER_PAGE_CAPS, key) ? TIER_PAGE_CAPS[key] : TIER_PAGE_CAPS.starter;
}

// The page ids a client gets, in menu order. `planPageNames` is the planner's list (names such as "Home", "Services"); names that have no page yet (Reviews, Service Areas) are ignored.
// With no usable list the tier's default is used. Home and Contact are always included; the cap then removes About, then Services.
export function choosePages(planPageNames, tierKey) {
  const names = Array.isArray(planPageNames) ? planPageNames : [];
  const wanted = new Set(ALWAYS_ON);
  names.forEach((name) => { const id = NAME_TO_ID[flat(name).toLowerCase()]; if (id) wanted.add(id); });
  if (names.length === 0) { wanted.add("services"); wanted.add("about"); }
  let ids = Object.keys(PAGE_FILES).filter((id) => wanted.has(id));
  const cap = tierCap(tierKey);
  for (const id of DROP_ORDER) { if (ids.length <= cap) break; ids = ids.filter((x) => x !== id); }
  return ids;
}

// The `pages` list written into the generated site.config.js (all four entries, each on or off), exactly the shape the template reads.
export function pagesConfig(ids) {
  const on = new Set(Array.isArray(ids) ? ids : []);
  return Object.keys(PAGE_FILES).map((id) => ({ id, enabled: ALWAYS_ON.includes(id) || on.has(id) }));
}

export function enabledIds(pages) {
  const list = Array.isArray(pages) ? pages : [];
  const on = new Set(ALWAYS_ON);
  list.forEach((entry) => { if (entry && typeof entry.id === "string" && Object.hasOwn(PAGE_FILES, entry.id) && entry.enabled === true) on.add(entry.id); });
  return Object.keys(PAGE_FILES).filter((id) => on.has(id));
}

// Which files the builder copies from the template: the shared files and ONLY the pages that are on.
export function filesFor(ids) {
  const on = new Set(enabledIds(pagesConfig(ids)));
  return { pages: Object.keys(PAGE_FILES).filter((id) => on.has(id)).map((id) => PAGE_FILES[id]), shared: [...SHARED_FILES] };
}

// Same rule as the template's own script (pageSeo in app.js), so the saved HTML and the finished page say the same thing.
export function pageFacts(facts, id, entry = {}) {
  const f = facts && typeof facts === "object" ? facts : {};
  if (id === "home" || !Object.hasOwn(PAGE_LABELS, id)) return { ...f };
  const name = flat(f.businessName);
  const own = flat(entry?.title).slice(0, 70);
  const title = own || (name ? `${PAGE_LABELS[id]} | ${name}` : PAGE_LABELS[id]);
  const description = flat(entry?.description).slice(0, 200) || f.description;
  // The contact page is the one that shows opening hours and the address, so it is the one that marks them up (static-seo.mjs).
  return { ...f, title, description, ...(id === "contact" && f.local ? { showLocal: true } : {}) };
}

const HERO_ONLY = new Set(["eyebrow", "headline", "subheadline", "cardMain", "cardAlt"]);
// Static SEO for one page. The hero parts only exist on the home page, so on the other pages their absence is expected and is not reported as skipped.
export function staticSeoForPage(html, facts, id, entry = {}) {
  const result = applyStaticSeo(html, pageFacts(facts, id, entry));
  const skipped = id === "home" ? result.skipped : result.skipped.filter((item) => !HERO_ONLY.has(item.part));
  const visit = id === "contact" ? visitSectionHtml(facts?.local) : "";
  if (!visit) return { html: result.html, applied: result.applied, skipped };
  if (!ONCE(result.html, VISIT_ANCHOR)) return { html: result.html, applied: result.applied, skipped: [...skipped, { part: "visit", reason: "anchor not found exactly once" }] };
  return { html: result.html.replace(VISIT_ANCHOR, () => visit), applied: [...result.applied, "visit"], skipped };
}

// The menu links and buttons that lead to a page that is switched off are removed from the saved HTML. Each one must exist exactly once, otherwise it is skipped and reported (never guessed at).
const ONCE = (html, needle) => html.split(needle).length === 2;
function navLine(id) { return new RegExp(`[ \\t]*<a href="\\./${PAGE_FILES[id].replace(".", "\\.")}" data-page="${id}">${PAGE_LABELS[id]}</a>\\n`); }
const HOME_ONLY = {
  services: [
    ['            <a class="secondary-button" id="secondary-cta" href="./services.html">View Services</a>\n', "the 'View Services' button"],
    ['        <p class="section-more"><a class="secondary-button" href="./services.html">See all services</a></p>\n', "the 'See all services' link"],
  ],
  about: [['          <p class="section-more" id="about-more" hidden><a class="secondary-button" href="./about.html">More about us</a></p>\n', "the 'More about us' link"]],
};
export function stripDisabledLinks(html, ids, pageId) {
  const on = new Set(enabledIds(pagesConfig(ids)));
  if (typeof html !== "string") return { html, removed: [], skipped: [{ part: "all", reason: "not text" }] };
  let out = html;
  const removed = [];
  const skipped = [];
  for (const id of Object.keys(PAGE_FILES)) {
    if (on.has(id)) continue;
    const pattern = navLine(id);
    const matches = out.match(new RegExp(pattern.source, "g")) || [];
    if (matches.length === 1) { out = out.replace(pattern, ""); removed.push(`menu link: ${id}`); } else skipped.push({ part: `menu link: ${id}`, reason: "link not found exactly once" });
    if (pageId === "home") {
      for (const [snippet, label] of HOME_ONLY[id] || []) {
        if (ONCE(out, snippet)) { out = out.replace(snippet, () => ""); removed.push(label); } else skipped.push({ part: label, reason: "anchor not found exactly once" });
      }
    }
  }
  return { html: out, removed, skipped };
}

// The sitemap lists every page that is on. The address must be a plain https origin (no path, query or credentials), otherwise there is no sitemap (null), never a guessed one.
export function sitemapXml(origin, ids) {
  const base = flat(origin).replace(/\/+$/, "");
  if (!/^https:\/\/[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i.test(base)) return null;
  const on = new Set(enabledIds(pagesConfig(ids)));
  const urls = Object.keys(PAGE_FILES).filter((id) => on.has(id)).map((id) => `  <url><loc>${base}/${id === "home" ? "" : PAGE_FILES[id]}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export function pageIdForFile(file) { return Object.keys(PAGE_FILES).find((id) => PAGE_FILES[id] === file) ?? null; }

function decode(base64) {
  const binary = atob(String(base64).replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}
function encode(text) {
  const bytes = new TextEncoder().encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

// One page of the saved site, in the base64 form the builder moves templates around in: the page's own title, description and share tags, then the menu cleanup for pages that are off.
// `ids` is the list of pages that are on. The same base64 comes back when nothing changed.
export function applyPageToBase64(base64, facts, id, ids, entry = {}) {
  const original = decode(base64);
  const seo = staticSeoForPage(original, facts, id, entry);
  const links = stripDisabledLinks(seo.html, ids, id);
  return { base64: links.html === original ? base64 : encode(links.html), seo: { applied: seo.applied, skipped: seo.skipped }, links: { removed: links.removed, skipped: links.skipped } };
}

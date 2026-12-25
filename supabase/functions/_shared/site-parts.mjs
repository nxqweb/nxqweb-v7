// A client's store and booking page on their OWN website address: /shop and /book. The website stays a set of plain files; these rules pass the two addresses on to our app, which draws the same
// store and booking page as always and puts the website's own menu and look around them (src/lib/sitePlace.ts, src/components/WebsiteAround.tsx).
// Pure functions: no network, no environment, no logging. Used by build-business-website.
//
// Rules kept here:
//  * Only /shop, /book and the app's own script and picture folders are passed on. Portal, owner and sign-in pages never exist on a client's address.
//  * Each site points only at its own store and its own booking page, by name. Nothing secret is written: both names and our address are public already.
//  * A "_redirects" file we did not write is never replaced or removed. That site then keeps its links as they were.
import { PAGE_FILES, PAGE_LABELS } from "./multi-page.mjs";
import { siteOrigin } from "./search-files.mjs";

export const PARTS_FILE = "site-parts.json";
export const RULES_FILE = "_redirects";
const MARK = "# Terium: shop and booking on this address. Written by the website builder, changes here are replaced.";
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const slug = (value) => (typeof value === "string" && SLUG.test(value) ? value : "");
const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

// products: the client's rows of client_products ({ product_family_slug, status }). A part that is paused or ended is not shown, whatever its own page says.
/** @param {{ products?: any[], storefront?: any, booking?: any, app?: string }} [input] */
export function chooseParts({ products = [], storefront = null, booking = null, app = "" } = {}) {
  const home = siteOrigin(app);
  const none = { shop: "", book: "", app: home };
  if (!home) return none;
  const stopped = new Set((Array.isArray(products) ? products : []).filter((row) => record(row).status !== "active").map((row) => record(row).product_family_slug));
  const store = record(storefront), workspace = record(booking);
  return {
    shop: store.status === "active" && !stopped.has("commerce") ? slug(store.store_slug) : "",
    book: workspace.public_enabled === true && workspace.status === "ready" && !stopped.has("booking") ? slug(workspace.public_slug) : "",
    app: home,
  };
}
export const hasParts = (parts) => Boolean(parts?.app && (parts.shop || parts.book));
export const partPaths = (parts) => (hasParts(parts) ? [...(parts.shop ? ["/shop"] : []), ...(parts.book ? ["/book"] : [])] : []);
export const isOurRules = (text) => typeof text === "string" && text.startsWith(MARK);

// "on-site" at the end tells our side that this page has another main address (netlify/edge-functions/public-words.ts leaves ours out). A file of the website itself always wins over these rules,
// so its own pictures in /brand and /fonts are never touched.
export function rulesText(parts, { listed = true } = {}) {
  if (!hasParts(parts)) return "";
  const end = listed ? "on-site" : "on-site-unlisted";
  const lines = [
    ...(parts.shop ? [["/shop", `/store/${parts.shop}/${end}`], ["/shop/*", `/store/${parts.shop}/:splat`]] : []),
    ...(parts.book ? [["/book", `/book/${parts.book}/${end}`]] : []),
    ["/assets/*", "/assets/:splat"], ["/brand/*", "/brand/:splat"], ["/fonts/*", "/fonts/:splat"],
  ];
  return `${MARK}\n${lines.map(([from, to]) => `${from} ${parts.app}${to} 200`).join("\n")}\n`;
}

// What the app needs to look like a part of this website. pageIds: the pages that are on, or null for the one-page template.
/** @param {any} parts @param {{ name?: string, brandLogo?: any, pageIds?: string[] | null, options?: any, listed?: boolean }} [facts] */
export function partsJson(parts, { name = "", brandLogo = null, pageIds = null, options = {}, listed = true } = {}) {
  if (!hasParts(parts)) return "";
  const links = Array.isArray(pageIds)
    ? ["home", ...Object.keys(PAGE_FILES).filter((id) => id !== "home" && pageIds.includes(id))].map((id) => ({ label: PAGE_LABELS[id], href: id === "home" ? "/" : `/${PAGE_FILES[id]}` }))
    : [{ label: "Home", href: "/" }, { label: "Services", href: "/#services" }, { label: "About", href: "/#about" }, { label: "Contact", href: "/#contact" }];
  const o = record(options), d = record(o.design), logo = record(brandLogo);
  return `${JSON.stringify({
    name, logo: typeof logo.src === "string" ? logo.src.replace(/^\.\//, "/") : "", show_name: logo.showName !== false, links, shop: parts.shop, book: parts.book, app: parts.app, listed,
    look: { theme_key: o.theme_key, color_mode: o.color_mode, site_style: o.site_style, design: { logo_size: d.logo_size, opening: d.opening, services: d.services, fonts: d.fonts, corners: d.corners, brand_color: d.brand_color } },
  }, null, 2)}\n`;
}

// "Shop" and "Book" in the saved page's own menu, before Contact, so they are there without scripts too. The one-page template hides its menu on phones, so there the two links also stand
// with the buttons under the headline. A page without the expected menu is left alone and reported.
const MENU = /(<nav aria-label="Primary navigation"[^>]*>\n)([\s\S]*?)(\n?[ \t]*<\/nav>)/;
/** @returns {{ html: string, added: string[], skipped: string[] }} */
export function addPartLinks(html, parts, { onePage = false } = {}) {
  if (typeof html !== "string" || !hasParts(parts)) return { html, added: [], skipped: [] };
  const wanted = partPaths(parts).filter((path) => !html.includes(`href="${path}"`));
  if (!wanted.length) return { html, added: [], skipped: [] };
  const label = (path) => (path === "/shop" ? "Shop" : "Book");
  if (!MENU.test(html)) return { html, added: [], skipped: wanted.map(label) };
  let out = html.replace(MENU, (_whole, open, inside, close) => {
    const lines = inside.split("\n").filter((line) => line.trim());
    const at = lines.findIndex((line) => />Contact<\/a>/.test(line));
    lines.splice(at < 0 ? lines.length : at, 0, ...wanted.map((path) => `        <a href="${path}">${label(path)}</a>`));
    return `${open}${lines.join("\n")}\n${close.replace(/^\n/, "")}`;
  });
  if (onePage) out = out.replace(/(<div class="hero-actions">[\s\S]*?)(\n[ \t]*<\/div>)/, (_whole, inside, close) => `${inside}\n${wanted.map((path) => `            <a class="secondary-button" href="${path}">${label(path)}</a>`).join("\n")}${close}`);
  return { html: out, added: wanted.map(label), skipped: [] };
}
/** @param {string} base64 @param {any} parts @param {{ onePage?: boolean }} [options] @returns {{ base64: string, added: string[], skipped: string[] }} */
export function addPartLinksToBase64(base64, parts, options) {
  if (!hasParts(parts)) return { base64, added: [], skipped: [] };
  const binary = atob(String(base64).replace(/\s/g, ""));
  const done = addPartLinks(new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0))), parts, options);
  if (!done.added.length) return { base64, added: done.added, skipped: done.skipped };
  let text = "";
  const bytes = new TextEncoder().encode(done.html);
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { base64: btoa(text), added: done.added, skipped: done.skipped };
}

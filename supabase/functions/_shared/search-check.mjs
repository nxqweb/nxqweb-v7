// The monthly "can search engines and AI assistants read this website" check: opens the site's own pages the way a crawler without scripts does and lists what is missing.
// Used by run-website-maintenance. Pure apart from read(url), which the caller gives: it returns { ok, text, headers } or throws. Nothing here says anything about a place in search results.
import { PAGE_FILES } from "./multi-page.mjs";
import { isOwnDomain, siteOrigin } from "./search-files.mjs";

export const MAX_PAGES = 40;
const AT_ONCE = 5; // a website is not hit with 40 requests at the same moment
const MIN_WORDS = 25;
const PARTS = ["/shop", "/book"]; // the client's store and booking page, forwarded from our app (site-parts.mjs)
const PLACEHOLDER_TITLE = /^(Terium|NXQX?)-Business Site$/i;
const flat = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

function attribute(html, tag, name, value, wanted) {
  for (const [found] of html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, "gi"))) {
    const read = (key) => new RegExp(`\\s${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(found);
    const match = read(name);
    if (match && flat(match[1] ?? match[2]).toLowerCase() === value) { const got = read(wanted); return flat(got?.[1] ?? got?.[2]); }
  }
  return "";
}

// What a reader without scripts gets from one page.
export function readPage(html) {
  const text = String(html ?? "");
  const bare = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ");
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(bare)?.[1] ?? /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(bare)?.[1] ?? bare;
  return {
    title: flat(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(text)?.[1]),
    description: attribute(text, "meta", "name", "description", "content"),
    headline: flat(/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(bare)?.[1]?.replace(/<[^>]+>/g, " ")),
    address: attribute(text, "link", "rel", "canonical", "href"),
    hidden: /\bnoindex\b/i.test(attribute(text, "meta", "name", "robots", "content")),
    words: (flat(main.replace(/<[^>]+>/g, " ")).match(/[\p{L}\p{N}]+/gu) ?? []).length,
    services_empty: /<([a-z]+)\b[^>]*\sid="service-grid"[^>]*>\s*<\/\1>/i.test(bare),
    business_details: /<script[^>]+type=["']application\/ld\+json["']/i.test(text),
  };
}

// True when robots.txt tells every crawler, or one that search and AI answers depend on, to stay away from the whole site.
const SEARCH_BOTS = ["*", "googlebot", "bingbot", "oai-searchbot", "chatgpt-user", "claude-searchbot", "claude-user"];
export function robotsBlocks(text, bots = SEARCH_BOTS) {
  let agents = [];
  let inRules = false;
  const rules = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const match = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === "user-agent") { if (inRules) agents = []; inRules = false; agents.push(value.toLowerCase()); continue; }
    inRules = true;
    if (value === "/") for (const agent of agents) rules.set(agent, key === "disallow" && rules.get(agent) !== "allow" ? "disallow" : "allow");
  }
  return bots.some((bot) => rules.get(bot) === "disallow");
}

// key: [area, how serious, title, what it means, does the next website update write this again by itself]
const ISSUES = {
  page_closed: ["links", "high", "A page does not open", "This page is listed on the website, but it did not open when we checked.", false],
  site_blocked: ["indexing", "high", "The website turns search engines away", "The file robots.txt tells at least one search engine or AI assistant not to read the website.", true],
  page_hidden: ["indexing", "high", "A page asks not to be listed", "The rest of the website may be listed, but this page tells search engines to leave it out.", false],
  title_missing: ["metadata", "high", "A page has no real title", "Search results show the page title as the link. This page has none, or still has the sample one.", true],
  title_repeated: ["metadata", "warning", "Pages share the same title", "Each page should have its own title, so people and search engines can tell them apart.", true],
  description_missing: ["metadata", "warning", "A page has no description", "Search engines may show this short text under the link.", true],
  headline_missing: ["content", "warning", "A page has no main headline", "The main headline tells readers and search engines what the page is about.", true],
  words_missing: ["content", "high", "Some words are missing for AI assistants", "Part of this page only appears after a script runs. Google can read it, but some AI assistants see a gap there.", true],
  business_details_missing: ["schema", "warning", "Business details are not marked up", "A small block with the name, area and contact details helps search engines understand the business.", true],
  site_map_missing: ["sitemap", "warning", "There is no site map yet", "A site map is a list of the website's pages that helps search engines find all of them.", true],
  site_map_incomplete: ["sitemap", "warning", "The site map misses a page", "This page is linked on the website but not in the site map.", true],
  main_address_missing: ["canonical", "warning", "A page does not state its main address", "Stating it tells search engines that your own domain is the one to show.", true],
  main_address_wrong: ["canonical", "high", "A page points to another address", "This page tells search engines that a different website is the real one.", true],
};

// "/shop" as a main address means /shop on the address the page was asked at, which is how search engines read it.
const resolved = (address, page) => { try { return new URL(address, page).toString(); } catch { return address; } };

// Returns the summary saved on the maintenance task plus issues: [{ key, category, severity, title, summary, auto_fixable, pages }].
export async function checkSearchSetup(address, read) {
  const base = siteOrigin(new URL(address).origin);
  const start = new URL("/", address).toString();
  const origin = new URL(start).origin;
  const found = new Map();
  const add = (key, path) => { const pages = found.get(key) ?? []; if (path && !pages.includes(path)) pages.push(path); found.set(key, pages); };
  const open = async (url) => { try { return await read(url); } catch { return { ok: false, text: "", headers: null }; } };

  const home = await read(start);
  if (!home.ok) throw new Error("The home page did not open, so the search check could not run.");
  const [map, robots] = await Promise.all([open(`${origin}/sitemap.xml`), open(`${origin}/robots.txt`)]);
  const mapText = map.ok && /<urlset\b/i.test(map.text) ? map.text : "";
  const mapped = [];
  for (const [, loc] of mapText.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)) { try { mapped.push(new URL(loc.replace(/&amp;/g, "&")).pathname); } catch { /* a broken line lists nothing */ } }
  const linked = Object.entries(PAGE_FILES).filter(([id, file]) => id !== "home" && new RegExp(`href=["'](\\./|/)?${file.replace(".", "\\.")}["'#?]`, "i").test(home.text)).map(([, file]) => `/${file}`);
  const paths = [...new Set(["/", ...linked, ...mapped])].slice(0, MAX_PAGES);

  const front = readPage(home.text);
  const pages = [];
  for (let from = 0; from < paths.length; from += AT_ONCE) {
    const some = paths.slice(from, from + AT_ONCE);
    const answers = await Promise.all(some.map((path) => (path === "/" ? home : open(`${origin}${path}`))));
    answers.forEach((got, index) => {
      const path = some[index];
      if (!got.ok) { add("page_closed", path); return; }
      const page = readPage(got.text);
      const address = page.address ? resolved(page.address, `${origin}${path}`) : "";
      pages.push({ path, ...page, address, hidden: page.hidden || /\bnoindex\b/i.test(got.headers?.get?.("x-robots-tag") ?? "") });
    });
  }

  // A client may ask to stay out of search. The builder then marks every page, so a hidden home page is a setting to show, not a fault to fix.
  const listed = !pages[0].hidden;
  const titles = new Map();
  for (const page of pages) {
    if (listed && page.hidden) add("page_hidden", page.path);
    if (!page.title || PLACEHOLDER_TITLE.test(page.title)) add("title_missing", page.path);
    else titles.set(page.title, [...(titles.get(page.title) ?? []), page.path]);
    if (!page.description) add("description_missing", page.path);
    if (!page.headline) add("headline_missing", page.path);
    // A location page is written whole, no script adds anything: a short one is short because little was said about the place. That is advice (seo-advice.mjs), not a fault.
    // The same goes for a store with no products yet; when its words are really missing, its name (the headline) is missing too.
    if ((page.words < MIN_WORDS && !page.path.startsWith("/locations/") && !(PARTS.includes(page.path) && page.headline)) || page.services_empty) add("words_missing", page.path);
    if (listed && isOwnDomain(origin)) {
      if (!page.address) add("main_address_missing", page.path);
      else if (!page.address.startsWith(`${origin}/`)) add("main_address_wrong", page.path);
    }
  }
  for (const group of titles.values()) if (group.length > 1) group.forEach((path) => add("title_repeated", path));
  if (listed && !front.business_details) add("business_details_missing", "/");
  if (listed && base) {
    if (robots.ok && robotsBlocks(robots.text)) add("site_blocked");
    if (!mapText) add("site_map_missing");
    else for (const path of linked) if (!mapped.includes(path)) add("site_map_incomplete", path);
  }

  const issues = [...found].map(([key, where]) => { const [category, severity, title, summary, fixable] = ISSUES[key]; return { key, category, severity, title, summary, auto_fixable: fixable, pages: where }; });
  return {
    healthy: !issues.some((issue) => issue.severity === "high"),
    listed,
    pages_checked: pages.map((page) => page.path),
    page_words: Object.fromEntries(pages.map((page) => [page.path, page.words])),
    site_map: Boolean(mapText),
    robots_file: robots.ok && /user-agent/i.test(robots.text),
    business_details: front.business_details,
    title_present: Boolean(front.title),
    title_length: front.title.length,
    description_present: Boolean(front.description),
    description_length: front.description.length,
    h1_present: Boolean(front.headline),
    canonical_present: Boolean(front.address),
    noindex_detected: !listed,
    issues,
  };
}

export const ISSUE_KEYS = Object.freeze(Object.keys(ISSUES));

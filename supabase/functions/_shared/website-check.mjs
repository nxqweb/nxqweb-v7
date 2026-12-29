// The free website check on our own public site: someone types a web address and gets a short, plain report about that site's front page.
// Pure: every outside call is passed in, so scripts/test-website-check.mjs runs the same code offline. Facts only, no AI, nothing is saved, and nothing here
// promises a place in search results. The words for each finding are in src/lib/websiteCheck.ts.
import { robotsBlocks } from "./search-check.mjs";

export const LIMITS = Object.freeze({ visitorHour: 5, visitorDay: 15, siteHour: 10, allDay: 400 });
export const MAX_PAGE_BYTES = 1_500_000;
const MAX_SIDE_BYTES = 64_000; // robots.txt, and just enough of the site map to see that it is one
export const OUR_NAME = "Terium-WebsiteCheck";
const MAX_MOVES = 4;
const SLOW_MS = 1_800;
const MIN_WORDS = 25;
const EMPTY_TITLE = /^(home|home ?page|index|welcome|untitled.*|my (web)?site|new (page|site)|website|default)$/i;

// ---- which addresses may be opened

// "Example.com/about" -> the front page of that site, or null when it is not the name of a public website.
/** @param {unknown} typed @returns {URL | null} */
export function frontPage(typed) {
  const text = String(typed ?? "").trim();
  if (!text || text.length > 300 || /\s|@/.test(text)) return null;
  const named = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  let url;
  try { url = new URL(named); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return null;
  return publicName(url.hostname) ? new URL(`https://${url.hostname.replace(/\.$/, "")}/`) : null;
}

const INSIDE_ONLY = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|test|example|invalid|onion|arpa)$/;
/** @param {string} host */
export function publicName(host) {
  const name = String(host ?? "").toLowerCase().replace(/\.$/, "");
  return name.length <= 253 && /^([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(name) && !INSIDE_ONLY.test(name);
}

// A public name can still point at a private machine, so the numbers behind it are looked at as well. Anything not clearly public is a no.
/** @param {string} ip */
export function publicNumber(ip) {
  const text = String(ip ?? "").toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(text)) {
    const [a, b, c, d] = text.split(".").map(Number);
    if ([a, b, c, d].some((part) => part > 255)) return false;
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  const first = /^([0-9a-f]{4}):([0-9a-f]{0,4}):/.exec(text);
  if (!first || !/^[23]/.test(first[1])) return false; // 2000::/3 is all of the public part
  const second = first[2].padStart(4, "0");
  return first[1] !== "2002" && !(first[1] === "2001" && (second === "0000" || second === "0db8"));
}

// ---- what the page says

const SIGNS = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", rsquo: "\u2019", lsquo: "\u2018", middot: "\u00b7", bull: "\u2022", copy: "\u00a9", reg: "\u00ae" };
const letter = (code) => (code > 31 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : " ");
const plain = (text) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (whole, number, hex, name) => (number ? letter(Number(number)) : hex ? letter(parseInt(hex, 16)) : SIGNS[name.toLowerCase()] ?? whole)).replace(/\s+/g, " ").trim();
const wordCount = (parts) => (plain(parts.join(" ")).match(/[\p{L}\p{N}]+/gu) ?? []).length;

const NOT_SHOWN = new Set(["script", "style", "noscript", "template", "title", "textarea", "svg"]);
const ASKED = new Set(["html", "meta", "link", "img", "script", "a", "iframe", "source", "video", "audio", "embed"]);
function attributes(text) {
  const found = new Map();
  for (const [, name, value] of text.matchAll(/([^\s=>"'/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)) {
    const key = name.toLowerCase();
    if (!found.has(key)) found.set(key, value === undefined ? "" : plain(value.replace(/^["']|["']$/g, "")));
  }
  return found;
}
// Where a tag ends: a ">" inside a quoted value does not count. -1 when it never ends.
function tagEnd(html, from) {
  let at = from;
  for (;;) {
    const end = html.indexOf(">", at);
    if (end < 0) return -1;
    const quoted = /=\s*(["'])/g;
    const part = html.slice(at, end);
    const quote = quoted.exec(part);
    if (!quote) return end;
    const close = html.indexOf(quote[1], at + quoted.lastIndex);
    if (close < 0) return -1;
    at = close + 1;
  }
}

// Walks through the page once from front to back. A stranger decides what is in it, so no pattern here may look at the same letters again and again (the test feeds it such a page).
export function walkPage(html) {
  const small = html.toLowerCase();
  const page = { tags: [], title: "", headline: "", links: [], form: false, body: [], main: null };
  let at = 0;
  let inMain = false;
  let link = null;
  let headline = null;
  const say = (text) => { if (!text.trim()) return; page.body.push(text); if (inMain) page.main.push(text); if (link) link.text.push(text); if (headline) headline.push(text); };
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) { say(html.slice(at)); break; }
    if (open > at) say(html.slice(at, open));
    if (small.startsWith("<!--", open)) { const end = html.indexOf("-->", open + 4); if (end < 0) break; at = end + 3; continue; }
    const named = /^<(\/?)([a-z][a-z0-9:-]{0,40})/.exec(small.slice(open, open + 44));
    if (!named) { at = open + 1; continue; }
    const [start, closing, name] = named;
    const end = tagEnd(html, open + start.length);
    if (end < 0) break;
    at = end + 1;
    if (closing) {
      if (name === "a" && link) { page.links.push({ href: link.href, text: plain(link.text.join(" ")) }); link = null; }
      if (name === "h1" && headline) { page.headline ||= plain(headline.join(" ")); headline = null; }
      if (name === "main") inMain = false;
      continue;
    }
    const values = ASKED.has(name) ? attributes(html.slice(open + start.length, end)) : null;
    if (values) page.tags.push({ name, values });
    if (name === "a") link = { href: values.get("href") ?? "", text: [values.get("aria-label") ?? ""] };
    if (name === "h1") headline = [];
    if (name === "form") page.form = true;
    if (name === "main") { inMain = true; page.main ??= []; }
    if (NOT_SHOWN.has(name) && html[end - 1] !== "/") {
      const close = small.indexOf(`</${name}`, at);
      if (close < 0) break;
      if (name === "title") page.title ||= plain(html.slice(at, close));
      at = close;
    }
  }
  page.words = wordCount(page.main ?? page.body);
  return page;
}

// Each finding: { key, state: "fine" | "fix" | "unsure", count? }. "unsure" is for a page that is drawn by a script: we read it without scripts, so we say so instead of guessing.
export function readFindings({ html, headers, ms, robots, siteMap, year }) {
  const page = walkPage(html);
  const named = (name) => page.tags.filter((tag) => tag.name === name).map((tag) => tag.values);
  const metas = named("meta");
  const meta = (key, name) => metas.find((tag) => tag.get(key)?.toLowerCase() === name && tag.get("content"))?.get("content") ?? "";
  const drawnByScript = page.words < MIN_WORDS && named("script").some((tag) => !/json/i.test(tag.get("type") ?? ""));
  const found = [];
  const add = (key, fine, extra = {}) => found.push({ key, state: fine ? "fine" : "fix", ...extra });
  const seen = (key, fine, extra = {}) => (!fine && drawnByScript ? found.push({ key, state: "unsure" }) : add(key, fine, extra));
  const pictures = named("img").filter((tag) => !["0", "1"].includes(tag.get("width") ?? "") && !["0", "1"].includes(tag.get("height") ?? "")); // counting pixels are not pictures
  const unnamed = pictures.filter((tag) => !tag.has("alt")).length;
  const unsafe = page.tags.filter(({ name, values }) => /^http:\/\//i.test((name === "link" ? /stylesheet/i.test(values.get("rel") ?? "") && values.get("href") : !["a", "meta", "html"].includes(name) && values.get("src")) || "")).length;
  const years = [...plain(page.body.join(" ")).matchAll(/(?:\u00a9|\bcopyright\b).{0,60}/gi)].flatMap(([line]) => (line.match(/\b(19|20)\d{2}\b/g) ?? []).map(Number)).filter((value) => value <= year + 1);
  const description = meta("name", "description");

  add("findable", !(["robots", "googlebot"].some((robot) => /\b(noindex|none)\b/i.test(meta("name", robot))) || /\bnoindex\b/i.test(headers?.get?.("x-robots-tag") ?? "") || robotsBlocks(robots, ["*", "googlebot", "bingbot"])));
  add("ai_readers", !robotsBlocks(robots, ["oai-searchbot", "chatgpt-user", "claude-searchbot", "claude-user"]));
  add("phone", /width\s*=\s*device-width/i.test(meta("name", "viewport")));
  add("title", Boolean(page.title) && !EMPTY_TITLE.test(page.title));
  seen("contact", page.form || page.links.some(({ href, text }) => /^(tel:|mailto:|sms:|https:\/\/(wa\.me|api\.whatsapp\.com))/i.test(href) || /contact|kontakt|contato|quote|\bbook|appointment|get in touch/i.test(`${href} ${text}`)));
  add("words", page.words >= MIN_WORDS, { count: page.words });
  add("fast", ms <= SLOW_MS, { count: Math.round(ms) });
  add("description", Boolean(description));
  add("safe_parts", unsafe === 0, { count: unsafe });
  seen("headline", Boolean(page.headline));
  if (pictures.length || drawnByScript) seen("pictures", pictures.length > 0 && unnamed === 0, { count: unnamed });
  add("share", Boolean(meta("property", "og:image") || meta("name", "og:image")));
  add("business_details", named("script").some((tag) => /^application\/ld\+json/i.test(tag.get("type") ?? "")));
  add("site_map", siteMap);
  add("language", named("html").some((tag) => /^[a-z]{2}/i.test(tag.get("lang") ?? "")));
  if (years.length) add("year", Math.max(...years) >= year - 1, { count: Math.max(...years) });
  return { findings: found, title: page.title.slice(0, 160), description: description.slice(0, 320) };
}

// robots.txt can turn away one robot by name. Ours is asked for by a visitor, so it only stays out when it is named itself.
export function turnsUsAway(robots) {
  let ours = false;
  let inRules = false;
  for (const line of String(robots ?? "").split(/\r?\n/)) {
    const match = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!match) continue;
    const value = match[2].trim().toLowerCase();
    if (match[1].toLowerCase() === "user-agent") { if (inRules) ours = false; inRules = false; ours = ours || value === OUR_NAME.toLowerCase(); continue; }
    inRules = true;
    if (ours && value === "/" && match[1].toLowerCase() === "disallow") return true;
  }
  return false;
}

// ---- one check, from the typed address to the answer

/**
 * deps.reserve(what, who, limit, seconds) -> false when used up; what is "visitor", "site" or "all"
 * deps.numbers(host) -> the addresses behind a name, [] when it does not exist
 * deps.get(url, most) -> at most that many bytes: { status, headers, text, ms }, never follows a move by itself, throws { name: "AbortError" } when it took too long
 */
export async function checkWebsite(payload, deps) {
  const no = (reason) => ({ ok: false, reason });
  const start = frontPage(payload && typeof payload === "object" ? payload.address : "");
  if (!start) return no("bad_address");
  if (!(await deps.reserve("visitor", "hour", LIMITS.visitorHour, 3_600)) || !(await deps.reserve("visitor", "day", LIMITS.visitorDay, 86_400))) return no("too_many");
  if (!(await deps.reserve("site", start.hostname.replace(/^www\./, ""), LIMITS.siteHour, 3_600))) return no("site_busy");
  if (!(await deps.reserve("all", "day", LIMITS.allDay, 86_400))) return no("busy");

  const allowed = new Map();
  const mayOpen = async (host) => {
    if (!publicName(host)) return "not_public";
    if (!allowed.has(host)) {
      const numbers = await deps.numbers(host);
      allowed.set(host, !numbers.length ? "not_found" : numbers.every(publicNumber) ? "" : "not_public");
    }
    return allowed.get(host);
  };
  const open = async (from, most = MAX_PAGE_BYTES) => {
    let url = from;
    for (let moves = 0; moves <= MAX_MOVES; moves += 1) {
      if (url.protocol !== "https:") return { problem: "not_safe" };
      if (url.port || url.username || url.password) return { problem: "not_public" };
      const problem = await mayOpen(url.hostname);
      if (problem) return { problem };
      let got;
      try { got = await deps.get(url, most); } catch (error) { return { problem: error?.name === "AbortError" || error?.name === "TimeoutError" ? "too_slow" : "not_safe" }; }
      const next = got.status >= 300 && got.status < 400 ? got.headers.get("location") : null;
      if (!next) return { ...got, url };
      try { url = new URL(next, url); } catch { return { problem: "error_page" }; }
    }
    return { problem: "goes_in_circles" };
  };

  // Plenty of sites answer only with the www in front. That is worth telling, not a reason to give up.
  let home = await open(start);
  let bareFails = false;
  if ((home.problem === "not_found" || home.problem === "not_safe") && !start.hostname.startsWith("www.")) {
    const second = await open(new URL(`https://www.${start.hostname}/`));
    if (!second.problem && second.status < 400) { home = second; bareFails = true; }
  }
  if (home.problem) return no(home.problem);
  if ([401, 403, 429, 503].includes(home.status)) return no("not_let_in");
  if (home.status < 200 || home.status >= 300) return no("error_page");
  if (!/html/i.test(home.headers.get("content-type") ?? "")) return no("not_a_page");

  const side = async (path) => { const got = await open(new URL(path, home.url), MAX_SIDE_BYTES); return !got.problem && got.status === 200 && !/html/i.test(got.headers.get("content-type") ?? "") ? got.text : ""; };
  const robots = await side("/robots.txt");
  if (turnsUsAway(robots)) return no("asked_us_not_to");
  const siteMap = /^\s*sitemap\s*:/im.test(robots) || /<(urlset|sitemapindex)\b/i.test(await side("/sitemap.xml"));
  const read = readFindings({ html: home.text, headers: home.headers, ms: home.ms, robots, siteMap, year: deps.year });
  if (bareFails) read.findings.unshift({ key: "without_www", state: "fix" });
  return { ok: true, address: home.url.hostname, ...read };
}

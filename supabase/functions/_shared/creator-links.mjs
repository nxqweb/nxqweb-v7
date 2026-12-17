// "Find me online" links for creators and small brands (owner plan 2026-12-08): ONLY links the client typed in themselves, never invented, never fetched.
// Path: the client's setup brief ("Links to show on the site (optional)", one link per line, "Label - https://...") -> prepare-build-plan (plan.creator_links)
// -> build-business-website (site.config.js "creatorLinks") -> the template's links section (hidden when there are none). Pure functions, no network.
// The label must match src/lib/websiteBrief.ts. Links are validated twice (here and again in the template): https only, a real host, no passwords, no scripts.

export const CREATOR_LINKS_LABEL = "Links to show on the site (optional)";
export const MAX_LINKS = 8;
export const MAX_LABEL = 60;
export const MAX_URL = 300;
export const CREATOR_LINKS_TITLE = "Find us online";
// The setup report is "Label: value" lines and a colon starts a new field; every address has a colon, so the form swaps it for a look-alike and the parser swaps it back.
export const COLON_STAND_IN = "∶";

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const UNSAFE_LABEL = /[<>]|(?:https?:\/\/|www\.|javascript:|data:|mailto:|tel:)/i;
const BARE_DOMAIN = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[/?#]\S*)?$/i;

// What kind of link it is decides the small tag on its card. Matched on the host only (exact or a subdomain), never on the rest of the address.
const KINDS = [
  ["Watch", ["youtube.com", "youtu.be", "vimeo.com", "twitch.tv", "tiktok.com"]],
  ["Shop", ["etsy.com", "gumroad.com", "shopify.com", "myshopify.com", "bigcartel.com", "teespring.com", "redbubble.com", "amazon.com"]],
  ["Support", ["patreon.com", "ko-fi.com", "buymeacoffee.com"]],
  ["Book", ["calendly.com", "cal.com", "acuityscheduling.com", "savvycal.com", "squareup.com"]],
  ["Follow", ["instagram.com", "x.com", "twitter.com", "facebook.com", "linkedin.com", "threads.net", "bsky.app", "discord.gg", "discord.com"]],
];
const matchesHost = (host, domain) => host === domain || host.endsWith(`.${domain}`);
export function linkKind(host) {
  const h = String(host ?? "").toLowerCase();
  for (const [kind, domains] of KINDS) if (domains.some((d) => matchesHost(h, d))) return kind;
  return "Link";
}

function clean(value, limit) {
  return String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, limit);
}

// Returns a safe https address string or "" (never throws). A bare "instagram.com/me" gets https:// added; "http://" is upgraded; every other scheme is refused.
export function safeHttpsUrl(raw) {
  let text = clean(raw, MAX_URL + 1).replaceAll(COLON_STAND_IN, ":");
  if (!text || text.length > MAX_URL || /\s/.test(text)) return "";
  if (/^http:\/\//i.test(text)) text = `https://${text.slice(7)}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) { if (!BARE_DOMAIN.test(text)) return ""; text = `https://${text}`; }
  let url;
  try { url = new URL(text); } catch { return ""; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password) return "";
  if (url.port || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) return "";
  if (!host.includes(".") || host === "localhost" || /^[\d.]+$/.test(host) || host.includes(":") || !/^[a-z0-9.-]+$/.test(host) || !/[a-z]{2,}$/.test(host)) return "";
  return url.toString();
}

// Used by the client form: one link per line, at most eight, colons made safe. Returns text for the report.
export function creatorLinksReportText(raw) {
  return String(raw ?? "")
    .split("\n")
    .map((line) => clean(line, MAX_LABEL + MAX_URL + 10).replaceAll(":", COLON_STAND_IN))
    .filter(Boolean)
    .slice(0, MAX_LINKS)
    .join("\n");
}

// "Label - https://..." (the address is the last word; the label is everything before it, minus a trailing dash). A line with only an address gets a label from its host.
export function parseCreatorLinks(text) {
  const items = [];
  for (const rawLine of String(text ?? "").split("\n")) {
    const line = clean(rawLine.replace(/^\s*-\s+/, "").replaceAll(COLON_STAND_IN, ":"), 1000);
    if (!line) continue;
    // The address is the first "https://..." in the line (text after it, like "(new)", is ignored); a bare "site.com/page" is accepted as the last word.
    const found = /https?:\/\/\S+/i.exec(line);
    let url = "", before = "";
    if (found) { url = safeHttpsUrl(found[0]); before = line.slice(0, found.index); }
    else { const parts = line.split(" "); url = safeHttpsUrl(parts.pop()); before = parts.join(" "); }
    if (!url) continue;
    const label = clean(before.replace(/\s*[-–—|]\s*$/, ""), MAX_LABEL);
    items.push({ label, url });
    if (items.length >= MAX_LINKS) break;
  }
  return normalizeCreatorLinks(items);
}

// Anything stored in a build plan is untrusted until it is normalized here. The kind is always recomputed from the address, never trusted from storage.
export function normalizeCreatorLinks(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const url = safeHttpsUrl(entry.url);
    if (!url || seen.has(url)) continue;
    let label = clean(entry.label, MAX_LABEL);
    if (UNSAFE_LABEL.test(label)) continue;
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (!label) label = host;
    seen.add(url);
    out.push({ label, url, kind: linkKind(host) });
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

// What the builder spreads into site.config.js: nothing at all when there are no links (the template then keeps the section hidden).
export function creatorLinksConfigExtra(value) {
  const items = normalizeCreatorLinks(value);
  return items.length ? { creatorLinks: { title: CREATOR_LINKS_TITLE, items } } : {};
}

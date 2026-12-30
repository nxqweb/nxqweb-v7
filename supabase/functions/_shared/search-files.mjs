// What search engines and AI assistants need to find every page of a client's website: the site map, robots.txt and each page's main address.
// Pure functions: no network, no environment, no logging. Used by build-business-website and build-business-seo-artifacts, so both write the same files.
//
// Rules kept here:
//  * No made-up address. Without a real https address there is no site map and no main address.
//  * A main address (canonical) is written only on the client's OWN domain. A free *.netlify.app address would tell Google to prefer the wrong place once a domain is connected.
//  * robots.txt invites every crawler, AI ones included. A site that asked not to be listed is NOT blocked there: a crawler has to open the page to read its "do not list" tag.
import { PAGE_FILES, enabledIds, pagesConfig } from "./multi-page.mjs";

const flat = (value) => String(value ?? "").trim();

// "https://maple.example.com" or "" for anything else (a path, a password, a port, http, one deploy's own address such as https://abc123--maple.netlify.app).
export function siteOrigin(value) {
  try {
    const url = new URL(flat(value));
    const ok = url.protocol === "https:" && !url.username && !url.password && !url.port && url.pathname === "/" && !url.search && !url.hash && url.hostname.includes(".") && !url.hostname.includes("--");
    return ok ? url.origin : "";
  } catch { return ""; }
}
export const isOwnDomain = (origin) => { const own = siteOrigin(origin); return Boolean(own) && !/\.netlify\.(app|com)$/.test(new URL(own).hostname); };

// The address from Netlify's own record of the site: the client's domain when one is attached, otherwise the free address.
export function originFromNetlifySite(site) {
  const s = site && typeof site === "object" ? site : {};
  return (flat(s.custom_domain) && siteOrigin(`https://${flat(s.custom_domain)}`)) || siteOrigin(s.ssl_url);
}

export const pagePath = (id) => (id === "home" ? "/" : `/${PAGE_FILES[id]}`);
// ids: the pages that are on (["home"] for the one-page template). extra: more paths on the same site, such as "/locations/chico/".
export function sitePaths(ids, extra = []) {
  const main = Array.isArray(ids) && ids.length === 1 && ids[0] === "home" ? ["home"] : enabledIds(pagesConfig(ids));
  const more = (Array.isArray(extra) ? extra : []).map(flat).filter((path) => /^\/[A-Za-z0-9%._~/-]*$/.test(path) && !path.startsWith("//") && !path.includes(".."));
  return [...new Set([...main.map(pagePath), ...more])];
}

export function siteMap(origin, paths) {
  const base = siteOrigin(origin);
  if (!base) return null;
  const urls = paths.map((path) => `  <url><loc>${`${base}${path}`.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

// Pass "" when the site has no known address yet or asked not to be listed: crawlers may still come in, there is just no site map to point at.
export function robotsText(origin) {
  const base = siteOrigin(origin);
  return `User-agent: *\nAllow: /\n${base ? `\nSitemap: ${base}/sitemap.xml\n` : ""}`;
}

// The page's main address and the address link previews use. Older ones are replaced, so a new domain takes over on the next build.
const CANONICAL = /[ \t]*<link rel="canonical"[^>]*>\n?/g;
const SHARE_URL = /[ \t]*<meta property="og:url"[^>]*>\n?/g;
export function applyMainAddress(html, origin, path, { listed = true } = {}) {
  if (typeof html !== "string" || html.split("</head>").length !== 2) return html;
  const bare = html.replace(CANONICAL, "").replace(SHARE_URL, "");
  if (!listed || !isOwnDomain(origin)) return bare;
  const address = `${siteOrigin(origin)}${path}`.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return bare.replace(/[ \t]*<\/head>/, (end) => `    <link rel="canonical" href="${address}" />\n    <meta property="og:url" content="${address}" />\n${end}`);
}

// The picture people see when they share a link to the site: the client's first photo, else their own background picture, else their logo. All three were checked before the builder
// put them in the site. pictures: the part of the site's settings that names them ({ gallery, design, brand, business }). Nothing to show, or a site that is not listed: no picture.
const SHARE_PICTURE = /[ \t]*<meta (?:property="og:image(?::alt)?"|name="twitter:card")[^>]*>\n?/g;
const OWN_PICTURE = /^\.\/((?:gallery|brand)\/[a-z0-9-]+\.(?:jpg|png|webp))$/;
export function sharePicture(pictures) {
  const p = pictures && typeof pictures === "object" ? pictures : {};
  const photo = Array.isArray(p.gallery?.items) ? p.gallery.items[0] : null;
  const name = flat(p.business?.name);
  const choices = [
    { src: photo?.src, alt: flat(photo?.alt) || name, large: true },
    { src: p.design?.background?.type === "image" ? p.design.background.src : "", alt: name, large: true },
    { src: p.brand?.logo?.src, alt: name ? `${name} logo` : "", large: false },
  ];
  for (const { src, alt, large } of choices) { const own = OWN_PICTURE.exec(flat(src)); if (own) return { path: `/${own[1]}`, alt, large }; }
  return null;
}
export function applySharePicture(html, origin, pictures, { listed = true } = {}) {
  if (typeof html !== "string" || html.split("</head>").length !== 2) return html;
  const bare = html.replace(SHARE_PICTURE, "");
  const base = siteOrigin(origin);
  const picture = sharePicture(pictures);
  if (!listed || !base || !picture) return bare;
  const safe = (text) => text.replace(/\s+/g, " ").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = [`<meta property="og:image" content="${base}${picture.path}" />`, ...(picture.alt ? [`<meta property="og:image:alt" content="${safe(picture.alt)}" />`] : []), `<meta name="twitter:card" content="${picture.large ? "summary_large_image" : "summary"}" />`];
  return bare.replace(/[ \t]*<\/head>/, (end) => `${lines.map((line) => `    ${line}\n`).join("")}${end}`);
}

// One page per service (service/<slug>/index.html) for plans from Growth up (owner decision 2026-12-25, "three honest steps"), in the client's own look.
// Only the client's own words: a service gets a page once they wrote enough about it, because a page with one sentence helps nobody and search engines ignore it. Nothing is made up and no AI is asked.
// Path: setup form ("Details about your services (optional)", one line per service) -> prepare-build-plan (plan.service_details) -> build-business-website (the pages, the links on the service cards, the site map).
// Pure functions, no network. The label must match src/lib/websiteBrief.ts.
import { localBusinessData, localBusinessScript } from "./local-seo.mjs";
import { TEMPLATES, templateFor, tierCap, TIER_PAGE_CAPS } from "./multi-page.mjs";
import { dressPlainPage, escapeHtml as esc } from "./plain-pages.mjs";
import { COLON_STAND_IN } from "./reviews.mjs";
import { applyMainAddress } from "./search-files.mjs";

export const SERVICE_DETAILS_LABEL = "Details about your services (optional)";
export const MAX_SERVICE_PAGES = 8;
export const MAX_DETAIL_TEXT = 1000;
export const MIN_DETAIL_WORDS = 25;
export const SERVICE_FOLDER = "service";

const BETWEEN = " = "; // the service and what the client wrote about it
const NEW_LINE = " | "; // a new line inside that text (the report has one line per service)
export const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
export const flat = (value) => [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim();
const lines = (value) => String(value ?? "").split("\n").map((line) => flat(line.replace(/[<>]/g, " ").replaceAll("|", "/"))).filter(Boolean);
export const nameKey = (name) => flat(name).toLowerCase();
export const wordCount = (value) => (String(value ?? "").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/gu) || []).length;
export const enoughForPage = (text) => wordCount(text) >= MIN_DETAIL_WORDS;
export const planHasServicePages = (tierKey) => tierCap(tierKey) > TIER_PAGE_CAPS.starter;

// ---- the setup form keeps everything as one text: a line per service. `details` is { "Roof repair": "what the client wrote\nsecond line" }.
export function serviceDetailsFromText(text) {
  const details = {};
  for (const line of String(text ?? "").split("\n")) {
    const at = line.indexOf(BETWEEN);
    if (at < 1) continue;
    const name = flat(line.slice(0, at).replace(/^\s*-\s+/, ""));
    const words = line.slice(at + BETWEEN.length).split(NEW_LINE).join("\n");
    if (name) details[name] = words;
  }
  return details;
}
// While somebody is typing nothing is tidied away, not even a space at the end.
export function serviceDetailsToText(details) {
  return Object.entries(record(details)).filter(([name, words]) => flat(name) && String(words ?? "").trim())
    .map(([name, words]) => `${flat(name).replaceAll(BETWEEN, " ")}${BETWEEN}${String(words).slice(0, MAX_DETAIL_TEXT).replace(/\r/g, "").replaceAll("|", "/").split("\n").join(NEW_LINE)}`).join("\n");
}
// For the signed report: only services that are on the list, tidied, colons made safe (a line with a colon would start a new field).
export function serviceDetailsReportText(text, services) {
  const known = new Map((Array.isArray(services) ? services : []).map((name) => [nameKey(name), flat(name)]));
  return Object.entries(serviceDetailsFromText(text)).filter(([name]) => known.has(nameKey(name))).slice(0, MAX_SERVICE_PAGES)
    .map(([name, words]) => [known.get(nameKey(name)), lines(words).join(NEW_LINE).slice(0, MAX_DETAIL_TEXT)]).filter(([, words]) => words)
    .map(([name, words]) => `${name}${BETWEEN}${words}`.replaceAll(":", COLON_STAND_IN)).join("\n");
}
// What a report field holds, as pairs of a name and the client's words. town-pages.mjs reads its own field with it too.
export const pairsFromReport = (report) => Object.entries(serviceDetailsFromText(String(report ?? "").replaceAll(COLON_STAND_IN, ":")));
export const parseServiceDetails = (report) => normalizeServiceDetails(pairsFromReport(report).map(([service, text]) => ({ service, text })));

// Anything stored in a build plan is untrusted until it is normalized here. A text with a link in it is left out: these pages have no links to other websites.
export const safeWords = (value) => { const text = lines(value).join("\n").slice(0, MAX_DETAIL_TEXT); return /https?:\/\/|www\.|javascript:|data:\S/i.test(text) ? "" : text; };
// key: what the entries call their name ("service" or "town").
export function normalizeDetails(value, key, max) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const name = flat(record(entry)[key]).replace(/[<>]/g, "").slice(0, 120);
    const text = safeWords(record(entry).text);
    if (!name || !text || seen.has(nameKey(name))) continue;
    seen.add(nameKey(name));
    out.push({ [key]: name, text });
    if (out.length >= max) break;
  }
  return out;
}
export const normalizeServiceDetails = (value) => normalizeDetails(value, "service", MAX_SERVICE_PAGES);

export const slugOf = (name) => flat(name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
export const servicePath = (slug) => `/${SERVICE_FOLDER}/${slug}/`;

// Which services get a page: [{ index, slug, path, title, summary, text }], in the order of the service cards. `services` is the list in site.config.js.
export function chooseServicePages(buildPlan, services) {
  const plan = record(buildPlan);
  if (templateFor(plan) !== TEMPLATES.v2 || !planHasServicePages(plan.product_tier_key)) return [];
  const details = new Map(normalizeServiceDetails(plan.service_details).map((entry) => [nameKey(entry.service), entry.text]));
  const used = new Set();
  return (Array.isArray(services) ? services : []).slice(0, MAX_SERVICE_PAGES).flatMap((service, index) => {
    const title = flat(record(service).title);
    const text = details.get(nameKey(title));
    if (!text || !enoughForPage(text)) return [];
    let slug = slugOf(title) || `service-${index + 1}`;
    if (used.has(slug)) slug = `${slug}-${index + 1}`;
    used.add(slug);
    return [{ index, slug, path: servicePath(slug), title, summary: flat(service.description), text }];
  });
}
// The cards on the home and services pages link to the pages that exist.
export const withServiceLinks = (config, pages) => (pages.length ? { ...config, services: config.services.map((service, index) => { const page = pages.find((item) => item.index === index); return page ? { ...service, page: page.path } : service; }) } : config);
// The same rule the template's script uses, so no other address can ever become a link on a card.
export const isServicePath = (value) => typeof value === "string" && /^\/service\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(value);

// Short lines are points on a list, longer ones are paragraphs.
export function wordsHtml(text) {
  const all = text.split("\n").map(flat).filter(Boolean);
  let html = "";
  let points = [];
  const close = () => { if (points.length) html += `\n        <ul>${points.map((point) => `<li>${esc(point)}</li>`).join("")}</ul>`; points = []; };
  for (const line of all) {
    const point = line.replace(/^[-*•–]\s*/, "");
    if (all.length > 1 && (point !== line || (line.length < 70 && !/[.!?]$/.test(line)))) { points.push(point); continue; }
    close();
    html += `\n        <p>${esc(line)}</p>`;
  }
  close();
  return html;
}

export const cut = (text, max) => { if (text.length <= max) return text; const part = text.slice(0, max - 1); const space = part.lastIndexOf(" "); return `${(space > max * 0.6 ? part.slice(0, space) : part).replace(/[\s,.;:-]+$/, "")}…`; };

// The frame every page of the client's own words shares: a service, a town (town-pages.mjs). Everything passed in is plain text; `facts` and `more` hold [label, html] and { title, links: [{ path, title }] }.
export function wordsPageHtml({ path, title, description, data, back, eyebrow, headline, lead, words, business, primaryCta, more, options, origin, listed, contact = "/contact.html", multiPage = true }) {
  const name = flat(business.name) || "Our Business";
  const area = flat(business.serviceArea);
  const phone = flat(business.phone);
  const email = flat(business.email);
  const facts = [
    ["Service area", esc(area)],
    ["Phone", phone ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">${esc(phone)}</a>` : ""],
    ["Email", email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ""],
  ].filter(([, value]) => value);
  const lists = more.filter((list) => list.links.length);
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#070b12" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <script type="application/ld+json">${localBusinessScript(data)}</script>
    <link rel="stylesheet" href="/styles.css" />
    <link rel="stylesheet" href="/pages.css" />
    <script type="module" src="/pages.js"></script>
  </head>
  <body class="plain-page">
    <header class="site-header">
      <a class="brand" href="/" aria-label="${esc(name)}, home page"><span class="brand-mark" id="brand-mark" aria-hidden="true"></span><span class="brand-logo-plate" id="brand-logo-plate" aria-hidden="true" hidden><img class="brand-logo" id="brand-logo" alt="" /></span><span id="brand-name"></span></a>
      <a class="plain-home" href="${back.path}">${esc(back.title)}</a>
    </header>
    <main class="place" id="main-content">
      <section class="place-top">
        <p class="eyebrow">${esc(eyebrow)}</p>
        <h1>${esc(headline)}</h1>${lead ? `
        <p class="place-lead">${esc(lead)}</p>` : ""}
        <div class="place-actions">
          <a class="primary-button" href="${contact}">${esc(flat(primaryCta) || "Contact us")}</a>${phone ? `
          <a class="secondary-button" href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">Call ${esc(phone)}</a>` : ""}
        </div>
      </section>${words ? `
      <section class="place-words" aria-labelledby="own-words-title">
        <h2 id="own-words-title">Good to know</h2>${wordsHtml(words)}
      </section>` : ""}${facts.length ? `
      <dl class="place-facts">
        ${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("\n        ")}
      </dl>` : ""}${lists.map((list, index) => `
      <nav class="place-more" aria-labelledby="more-title-${index + 1}">
        <h2 id="more-title-${index + 1}">${esc(list.title)}</h2>
        <ul>${list.links.map((link) => `<li><a href="${esc(link.path)}">${esc(link.title)}</a></li>`).join("")}</ul>
      </nav>`).join("")}
    </main>
    <footer>
      <strong id="footer-name"></strong>
      <nav aria-label="Legal"><a href="/privacy.html">Privacy</a> <a href="/terms.html">Terms</a> <a href="/accessibility.html">Accessibility</a></nav>
    </footer>
  </body>
</html>
`;
  // The title already names the business, so it is not added a second time.
  const dressed = dressPlainPage(html, { businessName: name, options, multiPage }).replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
  return applyMainAddress(dressed, origin, path, { listed });
}

// The business behind a page, as structured data that sits inside the page's own data.
export function providerData(business, origin) {
  const provider = localBusinessData({ name: flat(business.name) || "Our Business", url: origin, phone: flat(business.phone), email: flat(business.email), serviceArea: flat(business.serviceArea) });
  delete provider["@context"];
  return provider;
}

// page: one entry of chooseServicePages. all: every service of the site as it is on the cards ({ title, page }). towns: the town pages of the site. origin: "" when no address is known yet.
export function servicePageHtml({ page, all, towns = [], business, primaryCta, options, origin, listed }) {
  const name = flat(business.name) || "Our Business";
  const area = flat(business.serviceArea);
  // A long list of towns does not belong in a title.
  const place = area && area.length <= 40 ? ` in ${area}` : "";
  const title = `${page.title}${place} | ${name}`.length <= 70 ? `${page.title}${place} | ${name}` : cut(`${page.title} | ${name}`, 70);
  return wordsPageHtml({
    path: page.path, title, description: cut(flat(page.text), 160), back: { path: "/services.html", title: "All services" }, eyebrow: "Services", headline: page.title, lead: page.summary, words: page.text,
    data: { "@context": "https://schema.org", "@type": "Service", name: page.title, description: cut(flat(page.text), 500), ...(area ? { areaServed: area.slice(0, 160) } : {}), ...(origin ? { url: `${origin}${page.path}` } : {}), provider: providerData(business, origin) },
    more: [{ title: "Other services", links: all.filter((service) => isServicePath(service.page) && service.page !== page.path).map((service) => ({ path: service.page, title: service.title })) }, { title: "Towns we serve", links: towns }],
    business, primaryCta, options, origin, listed,
  });
}

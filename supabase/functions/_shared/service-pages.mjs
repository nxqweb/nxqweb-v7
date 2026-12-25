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
const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const flat = (value) => [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/\s+/g, " ").trim();
const lines = (value) => String(value ?? "").split("\n").map((line) => flat(line.replace(/[<>]/g, " ").replaceAll("|", "/"))).filter(Boolean);
const nameKey = (name) => flat(name).toLowerCase();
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
export const parseServiceDetails = (report) => normalizeServiceDetails(Object.entries(serviceDetailsFromText(String(report ?? "").replaceAll(COLON_STAND_IN, ":"))).map(([service, text]) => ({ service, text })));

// Anything stored in a build plan is untrusted until it is normalized here. A text with a link in it is left out: these pages have no links to other websites.
export function normalizeServiceDetails(value) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const service = flat(record(entry).service).replace(/[<>]/g, "").slice(0, 120);
    const text = lines(record(entry).text).join("\n").slice(0, MAX_DETAIL_TEXT);
    if (!service || !text || seen.has(nameKey(service)) || /https?:\/\/|www\.|javascript:|data:\S/i.test(text)) continue;
    seen.add(nameKey(service));
    out.push({ service, text });
    if (out.length >= MAX_SERVICE_PAGES) break;
  }
  return out;
}

const slugOf = (name) => flat(name).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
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
function body(text) {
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

const cut = (text, max) => { if (text.length <= max) return text; const part = text.slice(0, max - 1); const space = part.lastIndexOf(" "); return `${(space > max * 0.6 ? part.slice(0, space) : part).replace(/[\s,.;:-]+$/, "")}…`; };

// page: one entry of chooseServicePages. all: every service of the site as it is on the cards ({ title, page }). origin: "" when no address is known yet.
export function servicePageHtml({ page, all, business, primaryCta, options, origin, listed }) {
  const name = flat(business.name) || "Our Business";
  const area = flat(business.serviceArea);
  const phone = flat(business.phone);
  const email = flat(business.email);
  // A long list of towns does not belong in a title.
  const place = area && area.length <= 40 ? ` in ${area}` : "";
  const title = `${page.title}${place} | ${name}`.length <= 70 ? `${page.title}${place} | ${name}` : cut(`${page.title} | ${name}`, 70);
  const description = cut(flat(page.text), 160);
  const others = all.filter((service) => isServicePath(service.page) && service.page !== page.path);
  const provider = localBusinessData({ name, url: origin, phone, email, serviceArea: area });
  delete provider["@context"];
  const data = { "@context": "https://schema.org", "@type": "Service", name: page.title, description: cut(flat(page.text), 500), ...(area ? { areaServed: area.slice(0, 160) } : {}), ...(origin ? { url: `${origin}${page.path}` } : {}), provider };
  const facts = [
    ["Service area", esc(area)],
    ["Phone", phone ? `<a href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">${esc(phone)}</a>` : ""],
    ["Email", email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ""],
  ].filter(([, value]) => value);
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
      <a class="plain-home" href="/services.html">All services</a>
    </header>
    <main class="place" id="main-content">
      <section class="place-top">
        <p class="eyebrow">Services</p>
        <h1>${esc(page.title)}</h1>${page.summary ? `
        <p class="place-lead">${esc(page.summary)}</p>` : ""}
        <div class="place-actions">
          <a class="primary-button" href="/contact.html">${esc(flat(primaryCta) || "Contact us")}</a>${phone ? `
          <a class="secondary-button" href="tel:${esc(phone.replace(/[^\d+]/g, ""))}">Call ${esc(phone)}</a>` : ""}
        </div>
      </section>
      <section class="place-words" aria-labelledby="service-words-title">
        <h2 id="service-words-title">Good to know</h2>${body(page.text)}
      </section>${facts.length ? `
      <dl class="place-facts">
        ${facts.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("\n        ")}
      </dl>` : ""}${others.length ? `
      <nav class="place-more" aria-labelledby="other-services-title">
        <h2 id="other-services-title">Other services</h2>
        <ul>${others.map((service) => `<li><a href="${esc(service.page)}">${esc(service.title)}</a></li>`).join("")}</ul>
      </nav>` : ""}
    </main>
    <footer>
      <strong id="footer-name"></strong>
      <nav aria-label="Legal"><a href="/privacy.html">Privacy</a> <a href="/terms.html">Terms</a> <a href="/accessibility.html">Accessibility</a></nav>
    </footer>
  </body>
</html>
`;
  // The title already names the business, so it is not added a second time.
  const dressed = dressPlainPage(html, { businessName: name, options, multiPage: true }).replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
  return applyMainAddress(dressed, origin, page.path, { listed });
}

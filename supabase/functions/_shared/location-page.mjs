// One page per business location (locations/<slug>/index.html), in the client's own look. Pure functions, no network.
// `styled` is true only when the client's site already has pages.css (written by build-business-website). An older site gets the self-contained plain page below, so a location page never loses its styling.
import { localBusinessData, localBusinessScript } from "./local-seo.mjs";
import { dressPlainPage, escapeHtml as esc } from "./plain-pages.mjs";

const flat = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const phoneHref = (phone) => flat(phone).replace(/[^\d+]/g, "");
export const locationPath = (location) => `/locations/${encodeURIComponent(flat(location.seo_slug))}/`;

// The page's own address: complete when the live address is known, otherwise from the top of the site.
export function canonicalUrl(location, siteUrl) {
  const path = locationPath(location);
  try {
    const site = new URL(flat(siteUrl));
    return site.protocol === "https:" ? new URL(path, site.origin).href : path;
  } catch { return path; }
}

export function locationFacts(businessName, location, siteUrl) {
  const name = flat(businessName) || "Business";
  const city = flat(location.city);
  const region = flat(location.state_region);
  const place = [city, region].filter(Boolean).join(", ");
  const area = flat(location.service_area);
  return {
    name, city, region, place, area,
    title: flat(location.seo_title) || `${name} in ${place || flat(location.display_name) || "your area"}`,
    description: (flat(location.seo_description) || `${name} provides professional services in ${place || area || "this service area"}.`).slice(0, 160),
    canonical: canonicalUrl(location, siteUrl),
  };
}

// A street address is never written: a location row does not say whether customers may visit, and many local businesses work from home. The contact page shows it when the client said so (local-seo.mjs).
const structuredData = (facts, location) => localBusinessScript(localBusinessData({
  name: facts.name, description: facts.description, url: facts.canonical, phone: location.phone, email: location.email, serviceArea: facts.area || facts.place,
  customersVisit: false, address: { city: facts.city, region: facts.region, country: location.country_code },
}));

const headTags = (facts, location) => `<title>${esc(facts.title)}</title>
    <meta name="description" content="${esc(facts.description)}" />
    <link rel="canonical" href="${esc(facts.canonical)}" />
    <script type="application/ld+json">${structuredData(facts, location)}</script>`;

function styledPage(facts, location, services, look) {
  const phone = flat(location.phone);
  const email = flat(location.email);
  const contact = look.multiPage ? "/contact.html" : "/#contact";
  const details = [
    ["Location", esc(facts.place)],
    ["Service area", esc(facts.area)],
    ["Phone", phone ? `<a href="tel:${esc(phoneHref(phone))}">${esc(phone)}</a>` : ""],
    ["Email", email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ""],
  ].filter(([, value]) => value);
  const cards = services.length
    ? services.map((service, index) => [String(index + 1).padStart(2, "0"), flat(service.service_name) || "Service", flat(service.summary) || `Professional ${flat(service.service_name) || "service"} from ${facts.name}.`])
    : [["01", "Professional service", `Contact ${facts.name} to learn what is available in this location.`]];
  const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#070b12" />
    ${headTags(facts, location)}
    <link rel="stylesheet" href="/styles.css" />
    <link rel="stylesheet" href="/pages.css" />
    <script type="module" src="/pages.js"></script>
  </head>
  <body class="plain-page">
    <header class="site-header">
      <a class="brand" href="/" aria-label="${esc(facts.name)}, home page"><span class="brand-mark" id="brand-mark" aria-hidden="true"></span><span class="brand-logo-plate" id="brand-logo-plate" aria-hidden="true" hidden><img class="brand-logo" id="brand-logo" alt="" /></span><span id="brand-name"></span></a>
      <a class="plain-home" href="/">Back home</a>
    </header>
    <main class="place" id="main-content">
      <section class="place-top">
        <p class="eyebrow">${esc(flat(location.display_name) || facts.place || "Local service")}</p>
        <h1>${esc(facts.title)}</h1>
        <p class="place-lead">${esc(facts.description)}</p>
        <div class="place-actions">
          ${phone ? `<a class="primary-button" href="tel:${esc(phoneHref(phone))}">Call ${esc(phone)}</a>
          <a class="secondary-button" href="${contact}">Send a message</a>` : `<a class="primary-button" href="${contact}">Send a message</a>`}
        </div>
      </section>${details.length ? `
      <dl class="place-facts">
        ${details.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("\n        ")}
      </dl>` : ""}
      <section class="place-services" aria-labelledby="place-services-title">
        <h2 id="place-services-title">Services at this location</h2>
        <div class="service-grid">
          ${cards.map(([number, title, text]) => `<article class="service-card"><span aria-hidden="true">${number}</span><h3>${esc(title)}</h3><p>${esc(text)}</p></article>`).join("\n          ")}
        </div>
      </section>
    </main>
    <footer>
      <strong id="footer-name"></strong>
      <nav aria-label="Legal"><a href="/privacy.html">Privacy</a> <a href="/terms.html">Terms</a> <a href="/accessibility.html">Accessibility</a></nav>
    </footer>
  </body>
</html>
`;
  // The title is the location's own, so the business name is not added to it a second time.
  return dressPlainPage(page, { businessName: facts.name, options: look.options, multiPage: look.multiPage }).replace(/<title>[^<]*<\/title>/, () => `<title>${esc(facts.title)}</title>`);
}

// The page as it was before 2026-12-22, for a client site that has not been rebuilt since then.
function plainPage(facts, location, services) {
  const phone = flat(location.phone);
  const cards = services.map((s) => `<article class="service"><h2>${esc(s.service_name)}</h2><p>${esc(s.summary || `Professional ${String(s.service_name || "service")} from ${facts.name}.`)}</p></article>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${headTags(facts, location)}<style>body{margin:0;background:#070b12;color:#f6f8fb;font-family:Inter,system-ui,sans-serif}.shell{max-width:1080px;margin:auto;padding:72px 22px}.eyebrow{opacity:.7;text-transform:uppercase;letter-spacing:.15em}.hero{padding:80px 0;border-bottom:1px solid #ffffff18}.hero h1{font-size:clamp(2.4rem,7vw,5.5rem);max-width:900px;margin:.25em 0}.meta{opacity:.72}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;padding:45px 0}.service{background:#ffffff08;border:1px solid #ffffff12;border-radius:22px;padding:25px}a{color:#fff}.cta{display:inline-block;margin-top:20px;padding:14px 20px;border-radius:999px;background:#fff;color:#08101b;text-decoration:none;font-weight:800}</style></head><body><main class="shell"><section class="hero"><p class="eyebrow">${esc(location.display_name || facts.place || "Local service")}</p><h1>${esc(facts.title)}</h1><p class="meta">${esc(facts.description)}</p>${phone ? `<a class="cta" href="tel:${esc(phoneHref(phone))}">Call ${esc(phone)}</a>` : ""}</section><section class="grid">${cards || `<article class="service"><h2>Professional service</h2><p>Contact ${esc(facts.name)} to learn what is available in this location.</p></article>`}</section></main></body></html>`;
}

// look: { options, multiPage } from lookFromPlan (plain-pages.mjs).
export function locationPage({ businessName, location, services, look, styled, siteUrl }) {
  const facts = locationFacts(businessName, location, siteUrl);
  const list = Array.isArray(services) ? services : [];
  return styled ? styledPage(facts, location, list, look) : plainPage(facts, location, list);
}

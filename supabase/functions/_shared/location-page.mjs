// One page per business location (locations/<slug>/index.html), in the client's own look. Pure functions, no network. Written by extra-pages.mjs for clients with two or more open locations.
// Only facts the client gave for that location: a missing one is left out, never filled with a made-up sentence.
// `styled` is true only when the client's site already has pages.css (written by build-business-website). An older site gets the self-contained plain page below, so a location page never loses its styling.
import { cleanHours, hoursForPeople, localBusinessData, localBusinessScript } from "./local-seo.mjs";
import { dressPlainPage, escapeHtml as esc } from "./plain-pages.mjs";
import { cut, enoughForPage, record, safeWords, wordsHtml } from "./service-pages.mjs";
import { wordsVerdicts } from "./town-pages.mjs";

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

// What the client filled in on /client/business/locations about this one place (draft 75 keeps it in structured_data.page). Empty until then.
export function locationExtras(location) {
  const page = record(record(location?.structured_data).page);
  const visit = page.customers_visit === true;
  return { words: safeWords(page.words), hours: page.by_appointment === true ? [] : cleanHours(page.hours), byAppointment: page.by_appointment === true, visit, street: visit ? flat(location?.address_line1).slice(0, 200) : "" };
}

// Which open locations get a page. One location needs none: the website itself is its page. A row of pages that only differ in the city name is what Google calls doorway pages, so a location needs something of its own:
// a phone number no other location has, an address customers can visit, or enough words that do not repeat another location's.
// Returns one entry per open location: { location, why: "" (it gets a page) | "only_one" | "no_place" | "nothing_own" | { like: name } }.
export function locationVerdicts(locations) {
  const open = (Array.isArray(locations) ? locations : []).filter((location) => location?.status === "active" && /^[a-z0-9][a-z0-9-]{0,99}$/.test(flat(location.seo_slug)));
  const digits = open.map((location) => phoneHref(location.phone));
  const extras = open.map(locationExtras);
  const words = wordsVerdicts(open.map((location, index) => ({ name: flat(location.city) || flat(location.display_name), text: extras[index].words })));
  return open.map((location, index) => {
    if (open.length < 2) return { location, why: "only_one" };
    if (!flat(location.city)) return { location, why: "no_place" };
    const ownPhone = digits[index] && digits.filter((phone) => phone === digits[index]).length === 1;
    if (ownPhone || extras[index].street || words[index] === "") return { location, why: "" };
    return { location, why: typeof words[index] === "object" ? words[index] : "nothing_own" };
  });
}
export const chooseLocations = (locations) => locationVerdicts(locations).filter((entry) => entry.why === "").map((entry) => entry.location);

// current_client_create_location fills three fields with stock sentences ("Professional services from ..."). The client never wrote those, so they do not reach a page.
const head = (text, max) => text.slice(0, max).trim();
const stock = (location) => ({
  title: head(`${flat(location.display_name)} | ${flat(location.city)}, ${flat(location.state_region)}`, 160),
  description: head(`Professional services from ${flat(location.display_name)} in ${flat(location.city)}, ${flat(location.state_region)}.`, 155),
});
const ownText = (value, filler) => { const text = flat(value); return text === filler ? "" : text; };
const ownSummary = (service) => ownText(service.summary, head(`${flat(service.service_name)} available from this location.`, 500));

export function locationFacts(businessName, location, siteUrl, services = []) {
  const name = flat(businessName) || "Business";
  const city = flat(location.city);
  const region = flat(location.state_region);
  const place = [city, region].filter(Boolean).join(", ");
  const area = flat(location.service_area);
  const extras = locationExtras(location);
  const offered = services.map((service) => flat(service.service_name)).filter(Boolean);
  const phone = flat(location.phone);
  const filler = stock(location);
  const lead = ownText(location.seo_description, filler.description);
  const summary = [`${name} in ${place || flat(location.display_name) || area || "your area"}`, offered.length ? offered.slice(0, 5).join(", ") : "", extras.street, phone ? `Call ${phone}` : ""].filter(Boolean).join(". ");
  return {
    name, city, region, place, area, ...extras,
    title: ownText(location.seo_title, filler.title) || `${name} in ${place || flat(location.display_name) || "your area"}`,
    description: cut(lead || flat(extras.words) || `${summary}.`, 160),
    lead,
    canonical: canonicalUrl(location, siteUrl),
  };
}

// A street address is written only after the client said that customers may visit this location: many local businesses work from home.
const structuredData = (facts, location) => localBusinessData({
  name: facts.name, description: facts.description, url: facts.canonical, phone: location.phone, email: location.email, serviceArea: facts.area || facts.place,
  customersVisit: Boolean(facts.street), address: { line: facts.street, city: facts.city, region: facts.region, postal: location.postal_code, country: location.country_code }, hours: facts.hours, byAppointment: facts.byAppointment,
});
export const locationData = (businessName, location, siteUrl, services) => structuredData(locationFacts(businessName, location, siteUrl, services), location);

const headTags = (facts, location) => `<title>${esc(facts.title)}</title>
    <meta name="description" content="${esc(facts.description)}" />
    <link rel="canonical" href="${esc(facts.canonical)}" />
    <script type="application/ld+json">${localBusinessScript(structuredData(facts, location))}</script>`;

const hoursText = (facts) => (facts.byAppointment ? "By appointment" : hoursForPeople(facts.hours).map((row) => `${row.day}: ${row.text}`).map(esc).join("<br />"));

function styledPage(facts, location, services, look, others) {
  const phone = flat(location.phone);
  const email = flat(location.email);
  // The message then says which location it is about, and goes to the people who work there (draft migration 90). Only a clean address part goes into the link.
  const slug = flat(location.seo_slug), from = /^[a-z0-9][a-z0-9-]{0,99}$/.test(slug) ? `?place=${slug}` : "";
  const contact = look.multiPage ? `/contact.html${from}` : `/${from}#contact`;
  const details = [
    [facts.street ? "Address" : "Location", facts.street ? [facts.street, [facts.place, flat(location.postal_code)].filter(Boolean).join(" ")].filter(Boolean).map(esc).join("<br />") : esc(facts.place)],
    ["Opening hours", hoursText(facts)],
    ["Service area", esc(facts.area)],
    ["Phone", phone ? `<a href="tel:${esc(phoneHref(phone))}">${esc(phone)}</a>` : ""],
    ["Email", email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : ""],
  ].filter(([, value]) => value);
  const cards = services.filter((service) => flat(service.service_name)).map((service, index) => [String(index + 1).padStart(2, "0"), flat(service.service_name), ownSummary(service)]);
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
        <h1>${esc(facts.title)}</h1>${facts.lead ? `
        <p class="place-lead">${esc(facts.lead)}</p>` : ""}
        <div class="place-actions">
          ${phone ? `<a class="primary-button" href="tel:${esc(phoneHref(phone))}">Call ${esc(phone)}</a>
          <a class="secondary-button" href="${contact}">Send a message</a>` : `<a class="primary-button" href="${contact}">Send a message</a>`}
        </div>
      </section>${enoughForPage(facts.words) ? `
      <section class="place-words" aria-labelledby="own-words-title">
        <h2 id="own-words-title">About this location</h2>${wordsHtml(facts.words)}
      </section>` : ""}${details.length ? `
      <dl class="place-facts">
        ${details.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("\n        ")}
      </dl>` : ""}${cards.length ? `
      <section class="place-services" aria-labelledby="place-services-title">
        <h2 id="place-services-title">Services at this location</h2>
        <div class="service-grid">
          ${cards.map(([number, title, text]) => `<article class="service-card"><span aria-hidden="true">${number}</span><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}</article>`).join("\n          ")}
        </div>
      </section>` : ""}${others.length ? `
      <nav class="place-more" aria-labelledby="more-title-1">
        <h2 id="more-title-1">Other locations</h2>
        <ul>${others.map((link) => `<li><a href="${esc(link.path)}">${esc(link.title)}</a></li>`).join("")}</ul>
      </nav>` : ""}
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
  const cards = services.map((s) => `<article class="service"><h2>${esc(s.service_name)}</h2>${s.summary ? `<p>${esc(s.summary)}</p>` : ""}</article>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${headTags(facts, location)}<style>body{margin:0;background:#070b12;color:#f6f8fb;font-family:Inter,system-ui,sans-serif}.shell{max-width:1080px;margin:auto;padding:72px 22px}.eyebrow{opacity:.7;text-transform:uppercase;letter-spacing:.15em}.hero{padding:80px 0;border-bottom:1px solid #ffffff18}.hero h1{font-size:clamp(2.4rem,7vw,5.5rem);max-width:900px;margin:.25em 0}.meta{opacity:.72}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;padding:45px 0}.service{background:#ffffff08;border:1px solid #ffffff12;border-radius:22px;padding:25px}a{color:#fff}.cta{display:inline-block;margin-top:20px;padding:14px 20px;border-radius:999px;background:#fff;color:#08101b;text-decoration:none;font-weight:800}</style></head><body><main class="shell"><section class="hero"><p class="eyebrow">${esc(location.display_name || facts.place || "Local service")}</p><h1>${esc(facts.title)}</h1><p class="meta">${esc(facts.description)}</p>${phone ? `<a class="cta" href="tel:${esc(phoneHref(phone))}">Call ${esc(phone)}</a>` : ""}</section>${cards ? `<section class="grid">${cards}</section>` : ""}</main></body></html>`;
}

// look: { options, multiPage } from lookFromPlan (plain-pages.mjs). others: links to the other locations [{ path, title }].
export function locationPage({ businessName, location, services, look, styled, siteUrl, others = [] }) {
  const list = Array.isArray(services) ? services : [];
  const facts = locationFacts(businessName, location, siteUrl, list);
  return styled ? styledPage(facts, location, list, look, others) : plainPage(facts, location, list);
}

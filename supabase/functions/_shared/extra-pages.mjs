// The pages a client's website gets on top of its main pages: one per described service (Growth and up), per town (Intelligence and up) and per location (two or more open locations).
// Used by build-business-website (a full build) and build-business-seo-artifacts (only these pages, when the client changed words or a location later), so both always make the same pages. Pure functions, no network.
import { chooseLocations, locationPage, locationPath } from "./location-page.mjs";
import { chooseServicePages, cut, nameKey, normalizeServiceDetails, record, SERVICE_FOLDER, servicePageHtml, withServiceLinks, wordsPageHtml } from "./service-pages.mjs";
import { escapeHtml as esc } from "./plain-pages.mjs";
import { applyMainAddress, applySharePicture } from "./search-files.mjs";
import { chooseTownPages, normalizeTownDetails, TOWN_FOLDER, townPageHtml } from "./town-pages.mjs";

// Only these files are ever written or removed.
export const EXTRA_PAGE_FILES = new RegExp(`^(?:${SERVICE_FOLDER}|${TOWN_FOLDER}|locations)/[a-z0-9-]+/index\\.html$|^locations/index\\.html$`);
export const MAX_LOCATION_PAGES = 100;
const ALL_LOCATIONS = "/locations/";
const LINKS_ON_MAIN_PAGES = 12;

// saved: rows of client_page_words (draft 75), newer than the setup form: { kind: "service" | "town", name, words }. Empty words mean "no page for this one". Before the table exists the list is empty and the plan counts.
export function withSavedWords(buildPlan, saved) {
  const plan = record(buildPlan);
  const rows = (Array.isArray(saved) ? saved : []).map(record);
  if (!rows.length) return plan;
  const merge = (kind, entries) => {
    const mine = rows.filter((row) => row.kind === kind);
    const names = new Set(mine.map((row) => nameKey(row.name)));
    return [...entries.filter((entry) => !names.has(nameKey(entry[kind]))), ...mine.map((row) => ({ [kind]: row.name, text: row.words }))];
  };
  return { ...plan, service_details: merge("service", normalizeServiceDetails(plan.service_details)), town_details: merge("town", normalizeTownDetails(plan.town_details)) };
}

// config: what buildSiteConfig made (services, business, brand). locationServices: rows of client_location_services. look: lookFromPlan.
export function extraPages({ plan, config, locations = [], locationServices = [], look, styled = true, // false: the site was last built before pages.css existed, so it gets none of these pages until its next build
  origin = "", listed = true, pictures = config }) {
  const business = { name: config.business.name, type: config.business.type, serviceArea: config.business.serviceArea, phone: config.business.phone, email: config.business.email };
  const services = styled ? chooseServicePages(plan, config.services) : [];
  const towns = styled ? chooseTownPages(plan) : [];
  const places = chooseLocations(styled ? locations : []).slice(0, MAX_LOCATION_PAGES);
  const linked = withServiceLinks(config, services);
  const shared = { business, primaryCta: config.brand.primaryCta, options: look.options, origin, listed };
  const townLinks = towns.map((town) => ({ path: town.path, title: town.town }));
  const placeLinks = places.map((location) => ({ path: locationPath(location), title: String(location.display_name || location.city).trim() }));
  const files = {};
  for (const page of services) files[`${SERVICE_FOLDER}/${page.slug}/index.html`] = servicePageHtml({ page, all: linked.services, towns: townLinks, ...shared });
  for (const page of towns) files[`${TOWN_FOLDER}/${page.slug}/index.html`] = townPageHtml({ page, all: towns, services: services.map((service) => ({ path: service.path, title: service.title })), ...shared });
  places.forEach((location, index) => {
    const html = locationPage({
      businessName: business.name, location, services: locationServices.filter((service) => service.location_id === location.id), look, styled: true, siteUrl: origin,
      others: placeLinks.filter((_link, at) => at !== index).slice(0, LINKS_ON_MAIN_PAGES),
    });
    files[`${placeLinks[index].path.slice(1)}index.html`] = applyMainAddress(html, origin, placeLinks[index].path, { listed });
  });
  // More locations than fit on the main pages: one page lists them all, so every location page has a link that leads to it.
  const many = places.length > LINKS_ON_MAIN_PAGES;
  if (many) {
    files["locations/index.html"] = wordsPageHtml({
      path: ALL_LOCATIONS, title: cut(`Our locations | ${business.name}`, 70), description: cut(`All ${places.length} locations of ${business.name}: ${placeLinks.map((link) => link.title).join(", ")}`, 160),
      back: { path: "/", title: "Back home" }, eyebrow: "Where to find us", headline: "Our locations", lead: "", words: "", more: [{ title: "Choose a location", links: placeLinks }],
      data: { "@context": "https://schema.org", "@type": "ItemList", name: `Locations of ${business.name}`, itemListElement: placeLinks.map((link, index) => ({ "@type": "ListItem", position: index + 1, name: link.title, ...(origin ? { url: `${origin}${link.path}` } : {}) })) },
      ...shared, ...(look.multiPage ? {} : { contact: "/#contact", multiPage: false }),
    });
  }
  for (const file of Object.keys(files)) files[file] = applySharePicture(files[file], origin, pictures, { listed });
  return { config: linked, services, towns, locations: places, files, paths: [...services.map((page) => page.path), ...townLinks.map((link) => link.path), ...(many ? [ALL_LOCATIONS] : []), ...placeLinks.map((link) => link.path)],
    links: { townLinks, placeLinks: many ? [...placeLinks.slice(0, LINKS_ON_MAIN_PAGES - 1), { path: ALL_LOCATIONS, title: `All ${places.length} locations` }] : placeLinks } };
}

// The links to the town and location pages on the site's main pages, just before the end of the page. Without a link from the site itself a page counts as an orphan. Written into the saved page (no script needed) between two marks, so the next
// run replaces it. The look comes from classes the template already has.
const BLOCK = /\n?[ \t]*<!--places-->[\s\S]*?<!--\/places-->/g;
export function applyPlaceLinks(html, { townLinks = [], placeLinks = [] } = {}) {
  if (typeof html !== "string") return html;
  const bare = html.replace(BLOCK, "");
  const groups = [["places-locations", "Our locations", placeLinks], ["places-towns", "Towns we serve", townLinks]].filter(([, , links]) => links.length);
  if (!groups.length || bare.split("</main>").length !== 2) return bare;
  const block = groups.map(([id, title, links]) => `      <section class="section-shell contact-section" aria-labelledby="${id}">
        <div><h2 id="${id}">${title}</h2></div>
        <div class="hero-actions">${links.slice(0, LINKS_ON_MAIN_PAGES).map((link) => `<a class="secondary-button" href="${esc(link.path)}">${esc(link.title)}</a>`).join("")}</div>
      </section>`).join("\n");
  return bare.replace(/\n?([ \t]*)<\/main>/, (_all, space) => `\n      <!--places-->\n${block}\n      <!--/places-->\n${space}</main>`);
}

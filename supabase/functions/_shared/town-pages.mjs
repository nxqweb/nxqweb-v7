// One page per town a client really serves (town/<slug>/index.html), for plans from Intelligence up (owner decision 2026-12-25, "three honest steps").
// Only the client's own words about that town. Google treats many near-copies of one page with the name swapped as spam ("doorway pages"), so a town gets a page only when there is enough to say AND it does not
// repeat what was written about another town. Nothing is made up and no AI is asked.
// Path: setup form ("About the towns you serve (optional)", one line per town) or /client/business/pages -> plan.town_details -> extra-pages.mjs. Pure functions, no network. The label must match src/lib/websiteBrief.ts.
import { TEMPLATES, templateFor, tierCap, TIER_PAGE_CAPS } from "./multi-page.mjs";
import { COLON_STAND_IN } from "./reviews.mjs";
import { cut, enoughForPage, flat, MAX_DETAIL_TEXT, nameKey, normalizeDetails, pairsFromReport, providerData, record, safeWords, serviceDetailsFromText, slugOf, wordsPageHtml } from "./service-pages.mjs";

export const TOWN_DETAILS_LABEL = "About the towns you serve (optional)";
export const MAX_TOWN_PAGES = 12;
export const TOWN_FOLDER = "town";
export const planHasTownPages = (tierKey) => tierCap(tierKey) >= TIER_PAGE_CAPS.intelligence;

// For the signed report: one line per town, tidied, colons made safe (a line with a colon would start a new field).
export function townDetailsReportText(text) {
  return normalizeTownDetails(Object.entries(serviceDetailsFromText(text)).map(([town, words]) => ({ town, text: words })))
    .map((entry) => `${entry.town} = ${entry.text.split("\n").join(" | ").slice(0, MAX_DETAIL_TEXT)}`.replaceAll(":", COLON_STAND_IN)).join("\n");
}
export const normalizeTownDetails = (value) => normalizeDetails(value, "town", MAX_TOWN_PAGES);
export const parseTownDetails = (report) => normalizeTownDetails(pairsFromReport(report).map(([town, text]) => ({ town, text })));

// How much two texts share, from 0 to 1, by groups of three words in a row. The names themselves are taken out first: they are the part people swap.
function phrases(text, names) {
  let bare = ` ${flat(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  for (const name of names) { const key = nameKey(name).replace(/[^\p{L}\p{N}]+/gu, " ").trim(); if (key) bare = bare.replaceAll(` ${key} `, " "); }
  const words = bare.trim().split(/\s+/);
  return new Set(words.length < 3 ? words : words.slice(2).map((_word, at) => words.slice(at, at + 3).join(" ")));
}
export function alikeness(a, b, names = []) {
  const [one, two] = [phrases(a, names), phrases(b, names)];
  const shared = [...one].filter((phrase) => two.has(phrase)).length;
  return shared / Math.max(1, Math.min(one.size, two.size));
}
export const TOO_ALIKE = 0.5;

// entries: [{ name, text }] in order. Says for each one whether its words can carry a page: "" = yes, "empty", "short", or { like: name } when it repeats an earlier one.
export function wordsVerdicts(entries) {
  const names = entries.map((entry) => entry.name);
  const good = [];
  return entries.map(({ name, text }) => {
    if (!safeWords(text)) return "empty";
    if (!enoughForPage(text)) return "short";
    const twin = good.find((entry) => alikeness(entry.text, text, names) >= TOO_ALIKE);
    if (twin) return { like: twin.name };
    good.push({ name, text });
    return "";
  });
}

// Which towns get a page: [{ slug, path, town, text }], in the client's order.
export function chooseTownPages(buildPlan) {
  const plan = record(buildPlan);
  if (templateFor(plan) !== TEMPLATES.v2 || !planHasTownPages(plan.product_tier_key)) return [];
  const all = normalizeTownDetails(plan.town_details);
  const verdicts = wordsVerdicts(all.map(({ town, text }) => ({ name: town, text })));
  const used = new Set();
  return all.flatMap(({ town, text }, index) => {
    if (verdicts[index] !== "") return [];
    let slug = slugOf(town) || `town-${index + 1}`;
    if (used.has(slug)) slug = `${slug}-${index + 1}`;
    used.add(slug);
    return [{ slug, path: `/${TOWN_FOLDER}/${slug}/`, town, text }];
  });
}

// page: one entry of chooseTownPages. all: every town page. services: the services that have a page of their own ({ path, title }).
export function townPageHtml({ page, all, services, business, primaryCta, options, origin, listed }) {
  const name = flat(business.name) || "Our Business";
  const type = flat(business.type);
  const what = type && !/^(service )?business$/i.test(type) ? type.charAt(0).toUpperCase() + type.slice(1) : name;
  const headline = `${what} in ${page.town}`;
  const full = `${headline} | ${name}`;
  const title = what !== name && full.length <= 70 ? full : cut(`${name} in ${page.town}`, 70);
  return wordsPageHtml({
    path: page.path, title, description: cut(flat(page.text), 160), back: { path: "/", title: "Back home" }, eyebrow: "Where we work", headline, lead: "", words: page.text,
    data: { "@context": "https://schema.org", "@type": "Service", name: headline, description: cut(flat(page.text), 500), areaServed: { "@type": "City", name: page.town }, ...(origin ? { url: `${origin}${page.path}` } : {}), provider: providerData(business, origin) },
    more: [{ title: "Our services", links: services }, { title: "Other towns we serve", links: all.filter((town) => town.path !== page.path).map((town) => ({ path: town.path, title: town.town })) }],
    business, primaryCta, options, origin, listed,
  });
}

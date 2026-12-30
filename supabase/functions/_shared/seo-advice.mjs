// "What to do next" for plans from Intelligence up (owner decision 2026-12-25, "three honest steps"): up to five things that would really help, found by the search check on the client's own website and account.
// Every line names something that is missing right now. No scores, no promises about a place in search results, no AI. A line disappears by itself once the thing is done.
// Used by run-website-maintenance, which saves the list for /client/business/seo and puts the first two in the monthly report. Pure functions, no network.
import { withSavedWords } from "./extra-pages.mjs";
import { locationVerdicts } from "./location-page.mjs";
import { siteOrigin, isOwnDomain } from "./search-files.mjs";
import { cut, enoughForPage, MIN_DETAIL_WORDS, nameKey, normalizeServiceDetails, planHasServicePages, record } from "./service-pages.mjs";
import { TEMPLATES, templateFor } from "./multi-page.mjs";
import { normalizeTownDetails, planHasTownPages, wordsVerdicts } from "./town-pages.mjs";

export const MAX_ADVICE = 5;
export const ADVICE_IN_REPORT = 2;
export const planHasAdvice = planHasTownPages;
const ABOUT_WORDS = 60;

const names = (list, max = 4) => {
  const shown = list.slice(0, max);
  const rest = list.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown.join("");
};
const isAre = (list) => (list.length === 1 ? "has" : "have");

// plan: projects.build_plan. address: the live address. check: the answer of checkSearchSetup. facts: readExtraPageFacts (words saved later, open locations; `canSave` says whether the client has a place to write words yet).
// Returns [{ key, title, text, href, action }], the most useful first.
export function seoAdvice({ plan: buildPlan, address, check, facts = {} }) {
  const plan = withSavedWords(buildPlan, facts.saved);
  if (!planHasAdvice(plan.product_tier_key) || check?.listed === false) return [];
  const advice = [];
  const say = (key, title, text, href, action) => advice.push({ key, title, text, href, action });
  const origin = siteOrigin(new URL(address).origin);
  if (origin && !isOwnDomain(origin)) say("own_domain", "Use a web address of your own", "Your website is on a free address. With your own domain everything you build up in search belongs to you, and it is easier to remember.", "/client/domain", "Connect a domain");

  const many = templateFor(plan) === TEMPLATES.v2;
  if (many && facts.canSave && planHasServicePages(plan.product_tier_key)) {
    const written = new Map(normalizeServiceDetails(plan.service_details).map((entry) => [nameKey(entry.service), entry.text]));
    const without = (Array.isArray(plan.services) ? plan.services : []).map((service) => String(service ?? "").trim()).filter((service) => service && !enoughForPage(written.get(nameKey(service))));
    if (without.length) say("service_pages", without.length === 1 ? "One service has no page of its own" : `${without.length} services have no page of their own`,
      `${names(without)} ${isAre(without)} no page yet. Somebody who searches for one service wants a page about that service. ${MIN_DETAIL_WORDS} words from you are enough: what you do, how long it takes, what people always ask.`, "/client/business/seo#your-words", "Write about them");

    const towns = normalizeTownDetails(plan.town_details);
    const verdicts = wordsVerdicts(towns.map(({ town, text }) => ({ name: town, text })));
    const alike = towns.filter((_town, index) => typeof verdicts[index] === "object").map(({ town }) => town);
    const short = towns.filter((_town, index) => verdicts[index] === "short").map(({ town }) => town);
    if (!towns.length) say("town_pages", "Add the towns you work in", "Your plan includes a page for each town you serve. Write what is true there: jobs you did, how fast you can come, what people in that town need.", "/client/business/seo#your-words", "Add a town");
    else if (alike.length || short.length) say("town_words", "Some towns have no page yet",
      [alike.length ? `The words about ${names(alike)} are almost the same as those about another town, and Google sees copies as spam. Write what is different there.` : "", short.length ? `${names(short)} ${short.length === 1 ? "needs" : "need"} a little more: at least ${MIN_DETAIL_WORDS} words.` : ""].filter(Boolean).join(" "), "/client/business/seo#your-words", "Finish them");
  }

  const places = locationVerdicts(facts.locations).filter((entry) => entry.why !== "" && entry.why !== "only_one").map(({ location }) => String(location.display_name || location.city || "One location").trim());
  if (places.length) say("location_pages", places.length === 1 ? "One location has no page yet" : `${places.length} locations have no page yet`, `${names(places)} ${isAre(places)} nothing that sets ${places.length === 1 ? "it" : "them"} apart. A city and a phone number of ${places.length === 1 ? "its" : "their"} own are enough to start.`, "/client/business/locations", "Open Locations");

  const words = record(check?.page_words);
  if (!(Array.isArray(plan.reviews) && plan.reviews.length)) say("reviews", "Show what customers say", "There are no reviews on your website yet. Ask happy customers for one, then send us the best ones with a change request. Only real reviews go on your website.", "/client/reviews", "Ask for reviews");
  if (typeof words["/about.html"] === "number" && words["/about.html"] < ABOUT_WORDS) say("about_page", "Tell people who you are", `Your About page has only ${words["/about.html"]} words. Who started the business, how long have you done this, who comes to the door? Send us a few lines and we put them on the page.`, "/client/business/changes", "Send the words");
  return advice.slice(0, MAX_ADVICE);
}

// What was saved with an earlier check, read back safely.
export const savedAdvice = (metadata) => (Array.isArray(record(metadata).advice) ? metadata.advice : []).map(record).filter((item) => ["key", "title", "text", "href", "action"].every((key) => typeof item[key] === "string") && item.href.startsWith("/client/")).slice(0, MAX_ADVICE);
// The report page shows at most 300 characters per line (src/lib/reportCycle.ts).
export const adviceForReport = (metadata) => savedAdvice(metadata).slice(0, ADVICE_IN_REPORT).map((item) => cut(`${item.title}. ${item.text}`, 290));

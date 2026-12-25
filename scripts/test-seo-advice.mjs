// "What to do next" (Intelligence and up) and the place where a client adds words for service, town and location pages later. Offline: the rules, then the REAL maintenance function against a pretend website and database.
import fs from "node:fs";
import { runSearchScenarios } from "./lib/run-search-worker.mjs";
import { adviceForReport, MAX_ADVICE, planHasAdvice, savedAdvice, seoAdvice } from "../supabase/functions/_shared/seo-advice.mjs";
import { changedWords, friendly, locationPagesFromRow, pageWordsFromRow } from "../src/lib/ownPageWords.ts";
import { locationNote, savedNote } from "../src/lib/pageWordsNote.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const roof = "We check the whole roof, not only the leak, and most repairs take one day. You get photos before and after, and a written price before we start anything.";
const river = "Older houses near the river still carry two layers of shingles. We take both off, check the boards for rot and haul everything away the same afternoon.";

// ---------- the rules ----------
const plan = { website_template: "business-v2", product_tier_key: "intelligence", services: ["Roof repair", "Gutters"], service_details: [{ service: "Roof repair", text: roof }], reviews: [], town_details: [] };
const facts = { canSave: true, saved: [], locations: [] };
const site = { listed: true, page_words: { "/": 300, "/about.html": 22 } };
const ask = (over = {}) => seoAdvice({ plan, address: "https://maple.com/", check: site, facts, ...over });
const keys = (list) => list.map((item) => item.key);
check("only Intelligence and Enterprise get advice", ["intelligence", "enterprise"].every(planHasAdvice) && ["starter", "growth", ""].every((tier) => !planHasAdvice(tier) && ask({ plan: { ...plan, product_tier_key: tier } }).length === 0));
check("it names what is really missing", same(keys(ask()), ["service_pages", "town_pages", "reviews", "about_page"]) && ask()[0].text.startsWith("Gutters has no page yet.") && ask().at(-1).text.includes("only 22 words"), JSON.stringify(ask()));
const done = { plan: { ...plan, service_details: [{ service: "Roof repair", text: roof }, { service: "gutters", text: river }], town_details: [{ town: "Paradise", text: roof }], reviews: [{ quote: "Great", name: "Sam" }] }, check: { ...site, page_words: { "/about.html": 200 } } };
check("everything done: nothing to nag about", ask(done).length === 0, JSON.stringify(ask(done)));
check("words saved later count too", !keys(ask({ facts: { ...facts, saved: [{ kind: "service", name: "Gutters", words: river }, { kind: "town", name: "Paradise", words: roof }] } })).some((key) => key.includes("pages")));
const half = ask({ ...done, plan: { ...done.plan, town_details: [{ town: "Paradise", text: roof }, { town: "Durham", text: roof }, { town: "Biggs", text: "We go there." }] } });
check("towns that are copies or too short are named, with the reason", same(keys(half), ["town_words"]) && half[0].text.includes("Durham are almost the same") && half[0].text.includes("Biggs needs a little more"));
check("no advice to write words while there is no place to write them", !keys(ask({ facts: { ...facts, canSave: false } })).some((key) => /service|town/.test(key)));
check("a free address comes first, a website that stays out of search gets none", ask({ address: "https://maple.netlify.app/" })[0].key === "own_domain" && ask({ check: { ...site, listed: false } }).length === 0);
const place = (id, extra) => ({ id, status: "active", city: `City ${id}`, display_name: `Shop ${id}`, seo_slug: `shop-${id}`, ...extra });
const three = ask({ ...done, facts: { ...facts, locations: [place("a", { phone: "5550103000" }), place("b"), place("c")] } });
check("locations without anything of their own are named, one location alone is fine", three[0].key === "location_pages" && three[0].text.startsWith("Shop b and Shop c have nothing") && ask({ ...done, facts: { ...facts, locations: [place("a")] } }).length === 0, JSON.stringify(three));
const all = ask({ address: "https://maple.netlify.app/", facts: { ...facts, locations: [place("b"), place("c")] } });
check("never more than five, no promises, and every link leads into the portal", all.length === MAX_ADVICE && all.every((item) => item.href.startsWith("/client/") && !/rank|guarantee|first page|#1|top of google/i.test(item.title + item.text)));
const app = fs.readFileSync("src/App.tsx", "utf8");
check("every link is a real page", [...fs.readFileSync("supabase/functions/_shared/seo-advice.mjs", "utf8").matchAll(/"(\/client\/[^"#]+)(?:#[^"]*)?"/g)].map((match) => match[1]).filter((path) => path !== "/client/").every((path) => app.includes(`path === "${path}"`)) && fs.readFileSync("src/components/PageWords.tsx", "utf8").includes('id="your-words"'));
check("the page without an About page or an unread one gets no About advice", !keys(ask({ check: { listed: true, page_words: {} } })).includes("about_page") && !keys(ask({ check: { listed: true } })).includes("about_page"));
check("what was saved is read back safely", savedAdvice({ advice: all }).length === 5 && savedAdvice({ advice: [{ ...all[0], href: "https://evil.example" }, null, "x", { key: "a" }] }).length === 0 && [null, {}, { advice: "x" }].every((value) => savedAdvice(value).length === 0));
check("two lines at most go into the monthly report, short enough to be shown whole", adviceForReport({ advice: all }).length === 2 && adviceForReport({ advice: all.map((item) => ({ ...item, text: item.text.repeat(4) })) }).every((line) => line.length <= 300) && adviceForReport(undefined).length === 0);

// ---------- the real function ----------
const full = { ...plan, business: { name: "Maple", type: "Roofing", contact_phone: "(555) 010-2000", contact_email: "hello@example.com" }, information_architecture: { pages: ["Home", "Services", "About", "Contact"] } };
const steps = [{ run: "build" }, { run: "check" }];
const { results, stderr } = runSearchScenarios([
  { name: "intelligence", plan: full, site: { custom_domain: "maple.com" }, words: [], steps: [...steps, { run: "check", tables: { client_page_words: [{ kind: "service", name: "Gutters", words: river }] } }, { run: "check", broken: "client_locations" }] },
  { name: "before the draft", plan: full, site: { custom_domain: "maple.com" }, steps },
  { name: "growth", plan: { ...full, product_tier_key: "growth" }, words: [], steps },
]);
check("every scenario ran", results.size === 3, stderr);
if (results.size === 3) {
  const saved = (name, step = 1) => results.get(name)[step].artifacts.map((row) => keys(row.metadata.advice ?? [null]));
  check("the check saves the advice where the client's page reads it", saved("intelligence").length === 3 && saved("intelligence").every((list) => list.includes("service_pages") && list.includes("town_pages")), JSON.stringify(saved("intelligence")));
  check("a finished line is gone at the next check", !saved("intelligence", 2)[0].includes("service_pages") && saved("intelligence", 2)[0].includes("town_pages"));
  check("when something cannot be read the check still counts and gives no advice", results.get("intelligence")[3].status === 200 && saved("intelligence", 3).every((list) => list.length === 0));
  check("before the database update nobody is sent to a box that is not there", !saved("before the draft")[0].some((key) => /service|town/.test(key)));
  check("Growth gets the check without the advice", saved("growth").every((list) => list.length === 0) && results.get("growth")[1].body.result.healthy);
}

// ---------- the client's own words, later ----------
const row = { live: true, plan: { website_template: "business-v2", product_tier_key: "intelligence", services: ["Roof repair", "Gutters"], service_details: [{ service: "Roof repair", text: "One\nTwo" }], town_details: [{ town: "Paradise", text: roof }, { town: "Durham", text: river }] }, saved: [{ kind: "town", name: "durham", words: "" }, { kind: "service", name: "Gutters", words: river }] };
const mine = pageWordsFromRow(row);
check("the boxes start with the newest words of the client", mine.serviceText === `Roof repair = One | Two\nGutters = ${river}` && mine.townText === `Paradise = ${roof}` && mine.hasServices && mine.hasTowns && same(mine.services, ["Roof repair", "Gutters"]), JSON.stringify(mine));
check("plans without these pages get no boxes, and Growth gets only services", (() => { const at = (tier, template = "business-v2") => pageWordsFromRow({ ...row, plan: { ...row.plan, product_tier_key: tier, website_template: template } }); return !at("starter").hasServices && at("growth").hasServices && !at("growth").hasTowns && !at("enterprise", null).hasTowns; })() && !pageWordsFromRow(null).hasServices);
check("only real changes are sent, a removed town is sent as empty", same(changedWords("town", mine.townText, `Biggs = ${river}`), [{ kind: "town", name: "Paradise", words: "" }, { kind: "town", name: "Biggs", words: river }]) && changedWords("town", mine.townText, `paradise = ${roof} `).length === 0 && changedWords("service", "", "").length === 0);
check("a rule of the database is shown, a server error is not", friendly("You can describe up to 12 towns.") === "You can describe up to 12 towns." && friendly('relation "x" does not exist').startsWith("This could not be saved") && friendly(undefined).startsWith("This could not"));
const draft = fs.readFileSync("docs/drafts/migrations/75_page_words.sql", "utf8");
const reasons = [...draft.matchAll(/raise exception '([^']+)'/g)].map((match) => match[1]).filter((text) => !/^(Client workspace|Sign in|Unknown kind|Those details)/.test(text));
check("every reason the database can give a client is shown to them", reasons.length >= 12 && reasons.every((text) => friendly(text) === text), reasons.filter((text) => friendly(text) !== text).join(" | "));
check("the client is told when it goes live", savedNote(false, null).includes("when it is built") && savedNote(true, "2026-12-26T00:05:00Z", new Date("2026-12-26T00:00:00Z")).includes("within the hour") && savedNote(true, "2026-12-27T00:01:00Z", new Date("2026-12-26T00:00:00Z")).includes("tomorrow") && savedNote(true, null).includes("next update"));
check("a location is told what its page needs", ["", "only_one", "no_place", "nothing_own", { like: "Chico" }].map(locationNote).every((note, index, notes) => note.length > 20 && notes.indexOf(note) === index));
check("odd rows never crash the locations page", locationPagesFromRow(null).locations.length === 0 && locationPagesFromRow({ locations: [null, { id: "a", structured_data: { page: { hours: "x" } } }] }).locations[1].structured_data.page.hours.length === 0);
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll search advice checks passed (offline).");
process.exit(failures ? 1 : 0);

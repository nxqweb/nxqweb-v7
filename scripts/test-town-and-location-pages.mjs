// Pages per town and per location: made only from real facts the client gave, never near-copies of each other. Offline: the rules, the page texts, saving to a branch in one step,
// then the REAL builder, search lane and location functions against a pretend GitHub, Netlify and database (scripts/lib/search-worker-harness.mjs).
import fs from "node:fs";
import { runSearchScenarios } from "./lib/run-search-worker.mjs";
import { alikeness, chooseTownPages, MAX_TOWN_PAGES, parseTownDetails, planHasTownPages, TOWN_DETAILS_LABEL, townDetailsReportText, wordsVerdicts } from "../supabase/functions/_shared/town-pages.mjs";
import { applyPlaceLinks, extraPages, EXTRA_PAGE_FILES, withSavedWords } from "../supabase/functions/_shared/extra-pages.mjs";
import { locationPage, locationVerdicts } from "../supabase/functions/_shared/location-page.mjs";
import { blobName, savePages } from "../supabase/functions/_shared/github-pages.mjs";
import { readPage } from "../supabase/functions/_shared/search-check.mjs";
import { pageWordsNote, townsFromText } from "../src/lib/pageWordsNote.ts";
import { RESERVED_REPORT_LABELS } from "../src/lib/websiteBrief.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const paradise = "Many homes here were rebuilt after the fire, so most of our work is new metal roofs.\nWe finished eleven of them last year, and our yard on Clark Road is ten minutes away.";
const oroville = "Older houses near the river still carry two layers of shingles. We take both off, check the boards for rot and haul everything to the county dump the same afternoon.";
const swapped = "Many homes in Durham were rebuilt after the fire, so most of our work is new metal roofs.\nWe finished eleven of them last year, and our yard on Clark Road is ten minutes away.";

// ---------- towns ----------
check("only Intelligence and up have town pages", ["intelligence", "enterprise"].every(planHasTownPages) && ["starter", "growth", "", undefined].every((tier) => !planHasTownPages(tier)));
check("a text with only the town name swapped is a copy, two real texts are not", alikeness(paradise, swapped, ["Paradise", "Durham"]) > 0.8 && alikeness(paradise, oroville) < 0.2);
check("every town gets its own answer", same(wordsVerdicts([{ name: "Paradise", text: paradise }, { name: "Durham", text: swapped }, { name: "Oroville", text: oroville }, { name: "Orland", text: "We work here." }, { name: "Biggs", text: "" }, { name: "Gridley", text: `${oroville} https://bad.example` }]), ["", { like: "Paradise" }, "", "short", "empty", "empty"]));
check("a copy of a copy is still compared with the one that has the page", same(wordsVerdicts([{ name: "A", text: paradise }, { name: "B", text: paradise }, { name: "C", text: paradise }]), ["", { like: "A" }, { like: "A" }]));
const report = townDetailsReportText(`Paradise = ${paradise.replace("\n", " | ")}\nOroville = Note: ${oroville}`);
check("the signed report keeps one line per town, without colons, under a label the form knows", report.split("\n").length === 2 && !report.includes(":") && RESERVED_REPORT_LABELS.includes(TOWN_DETAILS_LABEL));
const towns = parseTownDetails(report);
check("the planner reads them back word for word", same(towns, [{ town: "Paradise", text: paradise }, { town: "Oroville", text: `Note: ${oroville}` }]), JSON.stringify(towns));
const plan = { website_template: "business-v2", product_tier_key: "intelligence", town_details: [...towns, { town: "Durham", text: swapped }] };
check("a town page needs the right plan and words of its own", same(chooseTownPages(plan).map((page) => page.path), ["/town/paradise/", "/town/oroville/"]) && chooseTownPages({ ...plan, product_tier_key: "growth" }).length === 0 && chooseTownPages({ ...plan, website_template: undefined }).length === 0 && chooseTownPages(null).length === 0);
const lots = Array.from({ length: 20 }, (_, i) => ({ town: `Town ${i}`, text: Array.from({ length: 30 }, (__, w) => `word${i}x${w}`).join(" ") }));
check("there is a limit to the number of towns", chooseTownPages({ ...plan, town_details: lots }).length === MAX_TOWN_PAGES);
check("odd town names get safe addresses that never clash", (() => { const paths = chooseTownPages({ ...plan, town_details: ["\u5c4b\u6839", "St. Mary's", "St Marys", "../../x"].map((town, i) => ({ town, text: lots[i].text })) }).map((page) => page.path); return new Set(paths).size === 4 && paths.every((path) => EXTRA_PAGE_FILES.test(`${path.slice(1)}index.html`)); })());

// ---------- the pages ----------
const config = { business: { name: "Maple & <Oak>", type: "roofing", serviceArea: "Butte County", phone: "(555) 010-2000", email: "hello@example.com" }, brand: { primaryCta: "Get a price" }, services: [{ title: "Roof repair", description: "" }] };
const look = { options: { theme_key: "warm_earth" }, multiPage: true };
const made = (over = {}) => extraPages({ plan, config, look, origin: "https://maple.com", listed: true, ...over });
const town = made().files["town/paradise/index.html"];
const read = readPage(town);
check("a town page says only what the client wrote, plus their own contact details", town.includes("<h1>Roofing in Paradise</h1>") && town.includes("<title>Roofing in Paradise | Maple &amp; &lt;Oak&gt;</title>") && town.includes("<p>Many homes here were rebuilt after the fire") && town.includes('<a href="/town/oroville/">Oroville</a>') && !town.includes("Durham") && read.words > 40, read.title);
check("search engines are told the town and the business behind the page", (() => { const data = JSON.parse(/ld\+json">([\s\S]*?)<\/script>/.exec(town)[1]); return data.areaServed.name === "Paradise" && data.provider.name === "Maple & <Oak>" && data.url === "https://maple.com/town/paradise/"; })() && read.address === "https://maple.com/town/paradise/");
check("a hidden website keeps town pages out of search", (() => { const html = made({ listed: false, look: { ...look, options: { seo: false } } }).files["town/paradise/index.html"]; return html.includes("noindex") && !html.includes("canonical"); })());
check("a website without the shared page look gets none of these pages until its next build", Object.keys(made({ styled: false, locations: [{ id: 1, status: "active", city: "Chico", seo_slug: "a", phone: "1234567" }, { id: 2, status: "active", city: "Biggs", seo_slug: "b", phone: "7654321" }] }).files).length === 0);

// ---------- words saved later ----------
const later = withSavedWords(plan, [{ kind: "town", name: "paradise", words: "" }, { kind: "town", name: "Biggs", words: oroville }, { kind: "service", name: "Roof repair", words: oroville }, { kind: "other", name: "x", words: "y" }]);
check("words saved later win over the setup form, and emptied ones take the page away", same(later.town_details.map((entry) => entry.town), ["Oroville", "Durham", "paradise", "Biggs"]) && same(chooseTownPages(later).map((page) => page.town), ["Oroville", "Durham"]) && same(later.service_details, [{ service: "Roof repair", text: oroville }]));
check("without saved words the plan stays as it is", withSavedWords(plan, []) === plan && withSavedWords(plan, null) === plan);

// ---------- locations ----------
const place = (id, city, extra = {}) => ({ id, status: "active", city, state_region: "CA", seo_slug: city.toLowerCase().replaceAll(" ", "-"), display_name: city, ...extra });
const page = (extra) => ({ structured_data: { page: extra } });
const why = (locations) => locationVerdicts(locations).map((entry) => entry.why);
check("one location needs no page of its own", same(why([place("a", "Chico", { phone: "5550103000" })]), ["only_one"]) && same(why([]), []));
check("two locations with nothing of their own get no page", same(why([place("a", "Chico"), place("b", "Paradise")]), ["nothing_own", "nothing_own"]));
check("a shared phone number is not a fact of one place, an own number is", same(why([place("a", "Chico", { phone: "555 010 3000" }), place("b", "Paradise", { phone: "(555) 010-3000" }), place("c", "Biggs", { phone: "555 010 4000" })]), ["nothing_own", "nothing_own", ""]));
check("own words count, copied ones do not, and a missing city never gets a page", same(why([place("a", "Chico", page({ words: paradise })), place("b", "Durham", page({ words: swapped.replace("Durham", "Chico") })), { ...place("c", "x"), city: "", phone: "5550105000" }]), ["", { like: "Chico" }, "no_place"]));
check("an address counts only when customers may come there", same(why([place("a", "Chico", { address_line1: "1 Main St" }), place("b", "Paradise", { address_line1: "2 Main St", ...page({ customers_visit: true }) })]), ["nothing_own", ""]));
check("closed locations and unsafe addresses are ignored", why([place("a", "Chico", { phone: "5550103000" }), { ...place("b", "Biggs", { phone: "5550104000" }), status: "closed" }, { ...place("c", "Gridley", { phone: "5550105000" }), seo_slug: "../x" }]).join() === "only_one");
const shop = place("a", "Chico", { phone: "(555) 010-3000", address_line1: "12 <Main> St", postal_code: "95926", ...page({ words: paradise, customers_visit: true, hours: [{ weekday: 1, start: "09:00", end: "17:00" }] }) });
const shopPage = (location = shop) => locationPage({ businessName: "Maple", location, services: [{ service_name: "Repairs", summary: "" }], look, styled: true, siteUrl: "https://maple.com", others: [{ path: "/locations/biggs/", title: "Biggs" }] });
check("a location page shows the address, hours, words, services and the way to the others", ["12 &lt;Main&gt; St", "Monday: 9 AM to 5 PM", "Sunday: Closed", "<p>Many homes here", "<h3>Repairs</h3>", '<a href="/locations/biggs/">Biggs</a>'].every((part) => shopPage().includes(part)), shopPage());
const hidden = shopPage({ ...shop, ...page({ words: paradise, hours: [{ weekday: 1, start: "09:00", end: "17:00" }], by_appointment: true }) });
check("a street address the client keeps private is nowhere in the page, not even in the hidden data", !hidden.includes("Main") && hidden.includes("By appointment") && !hidden.includes("9 AM"));
const thin = shopPage(place("b", "Biggs", { phone: "5550104000" }));
check("a missing fact is left out, never filled in", !/About this location|Opening hours|Service area|Email|trusted|professional|quality/i.test(thin.replace(/<nav[\s\S]*?<\/nav>/g, "")), thin);
const stock = locationPage({ businessName: "Maple", location: { ...place("b", "Biggs", { phone: "5550104000" }), display_name: "Biggs yard", seo_title: "Biggs yard | Biggs, CA", seo_description: "Professional services from Biggs yard in Biggs, CA." }, services: [{ service_name: "Repairs", summary: "Repairs available from this location." }], look, styled: true, siteUrl: "https://maple.com" });
check("stock sentences the database fills in for a new location never reach the page", stock.includes("<h1>Maple in Biggs, CA</h1>") && !/Professional services|available from this location/.test(stock) && stock.includes("<h3>Repairs</h3>"));
const chain = extraPages({ plan, config, look, origin: "https://maple.com", locations: Array.from({ length: 30 }, (_, i) => ({ ...place(`l${i}`, `City ${i}`), phone: `55501${String(i).padStart(5, "0")}` })) });
check("a chain gets one page that leads to every location, so the main pages stay short", chain.files["locations/index.html"].split('<li><a href="/locations/city-').length === 31 && chain.links.placeLinks.length === 12 && chain.links.placeLinks.at(-1).path === "/locations/" && chain.paths.includes("/locations/"));

// ---------- links on the main pages ----------
const front = "<main>\n    <p>Hi</p>\n    </main>";
const linked = applyPlaceLinks(front, { townLinks: [{ path: "/town/a/", title: "A & <b>" }], placeLinks: [] });
check("the main pages link to the towns, and doing it again changes nothing", linked.includes('<a class="secondary-button" href="/town/a/">A &amp; &lt;b&gt;</a>') && applyPlaceLinks(linked, { townLinks: [{ path: "/town/a/", title: "A & <b>" }] }) === linked);
check("no towns left: the links go away again", !applyPlaceLinks(linked, {}).includes("places") && applyPlaceLinks("no main here", { townLinks: [{ path: "/town/a/", title: "A" }] }) === "no main here");

// ---------- saving to the branch ----------
check("a file's name is the one git gives it", await blobName("hello\n") === "ce013625030ba8dba906f756967f9e9ca394464a");
const github = async (files, over = {}) => { const calls = []; const tree = await Promise.all(Object.entries(files).map(async ([path, text]) => ({ path, type: "blob", sha: await blobName(text) })));
  return { calls, call: async (method, path, body) => { calls.push({ method, path, body }); if (method !== "GET") return { sha: "new" }; return path.includes("/ref/") ? { object: { sha: "head" } } : path.includes("/commits/") ? { tree: { sha: "base" } } : { tree, ...over }; } }; };
const save = (hub, files, over = {}) => savePages({ call: hub.call, repository: "c/r", branch: "safe/x", files, owned: EXTRA_PAGE_FILES, message: "m", ...over });
{
  const hub = await github({ "index.html": "home", "town/a/index.html": "a", "town/b/index.html": "b", "locations/readme.txt": "keep" });
  const result = await save(hub, { "town/a/index.html": "a", "town/c/index.html": "c" });
  check("only changed pages are written and only old pages of these kinds are removed, in one commit", same(result.written, ["town/c/index.html"]) && same(result.removed, ["town/b/index.html"]) && hub.calls.filter((call) => call.path.endsWith("/commits")).length === 1 && hub.calls.at(-1).body.force === false && result.paths.includes("locations/readme.txt"));
  const again = await github({ "town/a/index.html": "a" });
  check("nothing changed: nothing is written", (await save(again, { "town/a/index.html": "a" })).commit === "" && again.calls.every((call) => call.method === "GET"));
  // Found on 2026-12-27 with pretend clients on a real database: the rule only knew "safe/...", while every website is built on the branch the database names, so no website could be built.
  const makers = fs.readdirSync("supabase/migrations").sort().flatMap((file) => [...fs.readFileSync(`supabase/migrations/${file}`, "utf8").matchAll(/safe_branch\s*:=\s*'([^']+)'/g)].map((match) => match[1]));
  const real = await Promise.all([...new Set(makers)].map(async (start) => (await save(await github({}), { "town/a/index.html": "a" }, { branch: `${start}0123456789abcdef-build` })).commit === "new"));
  check(`pages can be saved on the branch the database gives a client's website (${[...new Set(makers)].join(", ")})`, makers.length > 0 && real.every(Boolean));
  const fails = async (hubNow, files, over) => save(hubNow, files, over).then(() => false, () => hubNow.calls.every((call) => call.method === "GET"));
  check("never on the live branch, never outside its own folders, never from half a list", await fails(await github({}), {}, { branch: "main" }) && await fails(await github({}), { "index.html": "x" }) && await fails(await github({}, { truncated: true }), { "town/a/index.html": "a" }));
}

// ---------- the setup form ----------
check("the form says what is missing in plain words", pageWordsNote("", paradise, "town").startsWith("\u2713") && pageWordsNote("short", "one two", "town") === "23 more words for its own page." && pageWordsNote({ like: "Paradise" }, swapped, "town").includes("Paradise") && pageWordsNote("empty", "see https://x.example", "town").includes("web address") && pageWordsNote("empty", " ", "town") === "No page of its own yet.");
check("towns the client already typed become one-tap suggestions, vague words do not", same(townsFromText("Chico CA, Paradise CA and nearby areas; Butte County, 95926, online", ["Paradise CA"]), ["Chico CA"]) && same(townsFromText(""), []));
const portal = fs.readFileSync("src/pages/ClientPortal.tsx", "utf8");
check("the town boxes are only shown to plans that get the pages", /planHasTownPages\(previewTier\) \? <OptionalSection/.test(portal) && (portal.match(/\$\{TOWN_DETAILS_LABEL\}/g) || []).length >= 1);

// ---------- the real functions ----------
const full = { website_template: "business-v2", product_tier_key: "enterprise", business: { name: "Maple & Oak", type: "Roofing", contact_phone: "(555) 010-2000", contact_email: "hello@example.com", service_area: "Butte County" }, services: ["Roof repair"], information_architecture: { pages: ["Home", "Services", "About", "Contact"] }, town_details: towns };
const site = { custom_domain: "maple.com" };
const chico = { id: "l1", city: "Chico", display_name: "Chico shop", seo_slug: "chico", phone: "(555) 010-3000" };
const durham = { id: "l2", city: "Durham", display_name: "Durham yard", seo_slug: "durham", phone: "(555) 010-4000" };
const refresh = { run: "website_project_seo_refresh" };
const { results, stderr } = runSearchScenarios([
  { name: "build", plan: full, site, locations: [chico, durham], steps: [{ run: "build" }, { run: "check" }] },
  { name: "changed later", plan: full, site, words: [], locations: [chico], steps: [
    { run: "build" }, { ...refresh, publish: true }, { ...refresh, publish: true, tables: { client_page_words: [{ kind: "town", name: "Biggs", words: "We keep a truck parked in Biggs all week because the rice dryers there need their roofs checked before every single harvest, and we do that each August." }, { kind: "town", name: "Oroville", words: "" }] } },
    { ...refresh, publish: true, tables: { client_locations: [chico, durham] } }, { ...refresh, tables: { client_locations: [chico] } }] },
  { name: "tried again", plan: full, site, words: [], steps: [{ run: "build", site }, { ...refresh, fault: { netlify: 503 }, tables: { client_page_words: [{ kind: "town", name: "Oroville", words: "" }] } }, refresh, refresh] },
  { name: "half a list", plan: full, site, steps: [{ run: "build" }, { ...refresh, fault: { halfList: true } }] },
  { name: "words cannot be read", plan: full, site, words: [], steps: [{ run: "build" }, { ...refresh, broken: "client_page_words" }] },
  { name: "location worker", plan: full, site, locations: [chico], steps: [{ run: "website_location_seo_refresh" }, { run: "website_location_seo_refresh", tables: { client_locations: [chico, durham] } }, { run: "website_location_seo_refresh", tables: { client_locations: [chico, { ...durham, status: "closed" }] } }] },
]);
check("every scenario ran", results.size === 6, stderr);
if (results.size === 6) {
  const at = (name, step) => results.get(name)[step];
  const locs = (files) => [...(files["sitemap.xml"] || "").matchAll(/<loc>https:\/\/maple\.com([^<]+)</g)].map((match) => match[1]);
  const extra = (files) => Object.keys(files).filter((file) => EXTRA_PAGE_FILES.test(file)).sort();
  const built = at("build", 0);
  check("the builder writes a page per town and location, links them on the home and services pages, and lists them", same(extra(built.files), ["locations/chico/index.html", "locations/durham/index.html", "town/oroville/index.html", "town/paradise/index.html"]) && ["index.html", "services.html"].every((file) => ["/town/paradise/", "/locations/durham/"].every((path) => built.files[file].includes(`href="${path}"`))) && ["/town/oroville/", "/locations/chico/"].every((path) => locs(built.files).includes(path)), `${built.status} ${JSON.stringify(built.body).slice(0, 300)} ${extra(built.files)}`);
  check("the search check reads those pages and finds nothing wrong", at("build", 1).body.result?.healthy && at("build", 1).issues.filter((issue) => issue.status === "open").length === 0 && at("build", 1).body.result.pages_checked.includes("/locations/chico/"), JSON.stringify(at("build", 1).body.result?.issues));
  const quiet = at("changed later", 1);
  check("the search lane finds its own work done after a full build", quiet.status === 200 && same(extra(quiet.files), ["town/oroville/index.html", "town/paradise/index.html"]), JSON.stringify(quiet.body).slice(0, 300));
  const words = at("changed later", 2);
  check("words saved later become a page on the live website, emptied ones take theirs away", same(extra(words.files), ["town/biggs/index.html", "town/paradise/index.html"]) && locs(words.files).includes("/town/biggs/") && !locs(words.files).includes("/town/oroville/") && words.files["index.html"].includes("/town/biggs/") && !words.files["index.html"].includes("/town/oroville/"), `${words.status} ${extra(words.files)}`);
  const second = at("changed later", 3);
  check("a second location brings both location pages", extra(second.files).filter((file) => file.startsWith("locations/")).length === 2 && JSON.parse(second.files["seo.schema.json"]).locations.length === 2, `${second.status} ${extra(second.files)}`);
  check("back to one location: both pages, their links and their site map lines go", extra(at("changed later", 4).files).every((file) => file.startsWith("town/")) && !at("changed later", 4).files["index.html"].includes("/locations/") && !locs(at("changed later", 4).files).some((path) => path.startsWith("/locations/")));
  check("a refresh that failed halfway is still published by the next try", at("tried again", 1).status === 500 && at("tried again", 2).status === 200 && Boolean(at("tried again", 2).body.result?.seo_refresh_run_id), JSON.stringify([at("tried again", 1).body, at("tried again", 2).body]).slice(0, 600));
  check("half a list of files or words that cannot be read stop the job, no page is lost", at("half a list", 1).status === 500 && at("half a list", 1).commits === 0 && at("words cannot be read", 1).status === 500 && at("words cannot be read", 1).commits === 0);
  const [one, two, closed] = [0, 1, 2].map((step) => at("location worker", step));
  check("the first location alone gets no page", one.status === 200 && one.rows.length === 0 && one.commits === 0, JSON.stringify(one.body));
  check("the second one brings a page for both", same(two.rows.map((row) => row.status), ["ready", "ready"]) && two.queued.length === 0);
  check("closing it takes both pages away and asks for the website update that does it", same(closed.rows.map((row) => row.status), ["archived", "archived"]) && same(closed.queued, ["website_project_seo_refresh"]) && closed.commits === 0);
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll town and location page checks passed (offline).");
process.exit(failures ? 1 : 0);

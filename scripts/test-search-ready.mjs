// Can Google and AI assistants read a client's website? Offline: the page words, the site map, robots.txt, the main address and the monthly search check,
// then the REAL builder, SEO and maintenance functions against a pretend GitHub, Netlify and database (scripts/lib/search-worker-harness.mjs).
import fs from "node:fs";
import { runSearchScenarios } from "./lib/run-search-worker.mjs";
import { applyPageText, finishPageBase64 } from "../supabase/functions/_shared/page-text.mjs";
import { applyMainAddress, isOwnDomain, originFromNetlifySite, applySharePicture, robotsText, siteMap, siteOrigin, sharePicture, sitePaths } from "../supabase/functions/_shared/search-files.mjs";
import { MIN_DETAIL_WORDS, chooseServicePages, isServicePath, parseServiceDetails, servicePageHtml, serviceDetailsFromText, serviceDetailsReportText, serviceDetailsToText, SERVICE_DETAILS_LABEL } from "../supabase/functions/_shared/service-pages.mjs";
import { RESERVED_REPORT_LABELS } from "../src/lib/websiteBrief.ts";
import { ISSUE_KEYS, MAX_PAGES, checkSearchSetup, readPage, robotsBlocks } from "../supabase/functions/_shared/search-check.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const page = (name) => fs.readFileSync(`templates/${name}`, "utf8");

// 1. The words in the saved page
const config = {
  business: { name: "Maple & <Oak>", type: "Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico" }, brand: { primaryCta: "Ask \"now\"", secondaryCta: "See $& work" },
  about: { heading: "About us", body: "Two people\nand a <b>van</b>." }, trust: { points: ["Fair prices", "On time"] },
  services: Array.from({ length: 10 }, (_, i) => ({ title: `Service ${i + 1}`, description: "<script>alert(1)</script>" })),
  reviews: { title: "Kind words", items: [{ quote: "Great & quick", name: "Sam", detail: "Chico" }] }, creatorLinks: { items: [{ label: "Our shop", url: "https://shop.example.com/", kind: "Shop" }, { label: "Bad", url: "javascript:alert(1)" }] },
};
const home = applyPageText(page("business-v2/index.html"), config);
const services = applyPageText(page("business-v2/services.html"), config).html;
check("nothing a client typed becomes code in the page", [home.html, services].every((html) => !html.includes("alert(1)</script>") && !html.includes("<b>van") && !html.includes("<Oak>")) && services.includes("&lt;script&gt;alert(1)"));
check("a dollar sign in the words is kept as typed", home.html.includes("See $&amp; work"));
check("the services page lists eight services, the home page only as many as it shows", services.split('class="service-card"').length === 9 && home.html.split('class="service-card"').length - 1 === Number(/id="service-grid"[^>]*data-limit="(\d+)"/.exec(page("business-v2/index.html"))?.[1] ?? 8));
check("reviews and links are shown once there are some, and an unsafe link is left out", /<section(?![^>]*hidden)[^>]*id="reviews"/.test(home.html) && home.html.includes("Great &amp; quick") && home.html.includes("https://shop.example.com/") && !home.html.includes("javascript:"));
check("no reviews, no phone: the section and the button stay hidden", (() => { const html = applyPageText(page("business-v1/index.html"), { business: { name: "A", email: "a@example.com" } }).html; return /<section[^>]*id="reviews"[^>]*hidden/.test(html) && /<a[^>]*id="phone-link"[^>]*hidden/.test(html) && !/<a[^>]*id="email-link"[^>]*hidden/.test(html); })());
check("an empty config changes no words", (() => { const html = page("business-v2/index.html"); const { html: out } = applyPageText(html, {}); return out === html || out.replace(/ hidden/g, "") === html.replace(/ hidden/g, ""); })());
check("running it twice gives the same page", ["business-v1/index.html", "business-v2/index.html", "business-v2/contact.html", "business-v2/about.html"].every((file) => { const once = applyPageText(page(file), config).html; return applyPageText(once, config).html === once; }));
check("an id that is on the page twice is reported and left alone", same(applyPageText('<p id="about-body">a</p><p id="about-body">b</p>', config).skipped, ["about-body"]));
check("other alphabets survive the trip through base64", (() => { const out = finishPageBase64(Buffer.from('<p id="about-body">x</p>').toString("base64"), { about: { body: "Caf\u00e9 \u5c4b\u6839 \ud83c\udf3f" } }, { origin: "", path: "/", listed: true }); return Buffer.from(out.base64, "base64").toString("utf8").includes("Caf\u00e9 \u5c4b\u6839 \ud83c\udf3f"); })());

// 2. Site map, robots.txt, main address
const bad = ["http://a.example.com", "https://a.example.com/path", "https://u:p@a.example.com", "https://a.example.com?x=1", "https://a.example.com:8443", "https://", "javascript:alert(1)", "https://x.com/<script>", "https://main--a.netlify.app", "", null];
check("only a plain https address counts, never one deploy's own address", bad.every((value) => siteOrigin(value) === "" && siteMap(value, ["/"]) === null) && siteOrigin("https://a.example.com/") === "https://a.example.com");
check("the client's domain wins over the free address", originFromNetlifySite({ custom_domain: "www.maple.com", ssl_url: "https://maple.netlify.app" }) === "https://www.maple.com" && originFromNetlifySite({ ssl_url: "https://maple.netlify.app" }) === "https://maple.netlify.app" && originFromNetlifySite(null) === "");
check("pages that are off are not listed, odd extra paths are dropped", same(sitePaths(["home", "services", "contact"], ["/locations/chico/", "//evil.example", "/a/../b", "https://evil.example/", "/a b"]), ["/", "/services.html", "/contact.html", "/locations/chico/"]) && same(sitePaths(["home"]), ["/"]));
check("robots.txt lets everybody in and names a site map only when there is one", !robotsBlocks(robotsText("https://a.example.com")) && robotsText("https://a.example.com").includes("Sitemap: https://a.example.com/sitemap.xml") && !robotsText("").includes("Sitemap"));
const head = "<head>\n    <title>x</title>\n  </head>";
const own = applyMainAddress(head, "https://maple.com", "/about.html");
check("the main address is written once, and a new domain replaces the old one", own.includes('<link rel="canonical" href="https://maple.com/about.html" />') && applyMainAddress(own, "https://maple.com", "/about.html") === own && !applyMainAddress(own, "https://oak.com", "/about.html").includes("maple.com"));
check("no main address on the free address or on a hidden site", applyMainAddress(own, "https://maple.netlify.app", "/") === head && applyMainAddress(own, "https://maple.com", "/", { listed: false }) === head && !isOwnDomain("https://maple.netlify.app"));

// The picture for shared links
const looks = { business: { name: "Maple & <Oak>" }, gallery: { items: [{ src: "./gallery/work-01.jpg", alt: 'A "new" roof' }] }, design: { background: { type: "image", src: "./brand/background.webp" } }, brand: { logo: { src: "./brand/logo.png" } } };
check("a photo of their work comes first, then their background, then their logo", same([looks, { ...looks, gallery: null }, { ...looks, gallery: null, design: { background: { type: "style", style: "grid" } } }, {}, null].map((item) => sharePicture(item)?.path ?? null), ["/gallery/work-01.jpg", "/brand/background.webp", "/brand/logo.png", null, null]));
check("only the client's own checked pictures can be named", ["https://evil.example/a.jpg", "./gallery/../x.jpg", "./gallery/a.svg", "./other/a.jpg", '"><script>', 5].every((src) => sharePicture({ gallery: { items: [{ src }] } }) === null));
const shared = applySharePicture(head, "https://maple.com", looks);
check("it is written once with its full address and its description, and safe", shared.includes('<meta property="og:image" content="https://maple.com/gallery/work-01.jpg" />') && shared.includes('og:image:alt" content="A &quot;new&quot; roof"') && shared.includes('content="summary_large_image"') && applySharePicture(shared, "https://maple.com", looks) === shared);
check("another picture or domain takes over, and without one nothing is left", !applySharePicture(shared, "https://oak.com", { brand: looks.brand }).includes("work-01") && applySharePicture(shared, "https://maple.com", {}) === head && applySharePicture(shared, "", looks) === head && applySharePicture(shared, "https://maple.com", looks, { listed: false }) === head);

// 3. The check itself
check("robots.txt rules are read per crawler", robotsBlocks("User-agent: *\nDisallow: /") && robotsBlocks("User-agent: GPTBot\nUser-agent: OAI-SearchBot\nDisallow: / # no") && !robotsBlocks("User-agent: GPTBot\nDisallow: /") && !robotsBlocks("User-agent: *\nDisallow: /private\nAllow: /") && !robotsBlocks(""));
check("words inside scripts and comments do not count", readPage("<body><main><!-- one two --><script>three four</script><p>five</p></main></body>").words === 1);
const web = (files, base = "https://maple.com") => async (url) => { const text = files[url.replace(base, "")]; return { ok: text !== undefined, text: text ?? "", headers: null }; };
const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`/locations/${i}/`, "x"]));
const bare = await checkSearchSetup("https://maple.com", web({ "/": "<title>Terium-Business Site</title><a href='./about.html'>", "/sitemap.xml": siteMap("https://maple.com", ["/", ...Object.keys(many)]), ...many }));
const keys = (result) => result.issues.map((issue) => issue.key).sort();
check("an empty page is called out for everything it lacks", ["title_missing", "description_missing", "headline_missing", "words_missing", "business_details_missing", "main_address_missing", "page_closed", "site_map_incomplete"].every((key) => keys(bare).includes(key)) && !bare.healthy, keys(bare).join());
check("a big website is not read without end", bare.pages_checked.length < MAX_PAGES + 1);
check("a home page that does not open fails the check instead of passing", await checkSearchSetup("https://maple.com", web({})).then(() => false, () => true));
const partsOf = async (shop, book = shop) => { // the store and booking page as they arrive on a client's own address
  const front = `<title>Maple</title><meta name="description" content="d"><link rel="canonical" href="https://maple.com/"><script type="application/ld+json">{}</script><h1>Maple</h1>${"word ".repeat(30)}`;
  const found = await checkSearchSetup("https://maple.com", web({ "/": front, "/robots.txt": robotsText("https://maple.com"), "/sitemap.xml": siteMap("https://maple.com", ["/", "/shop", "/book"]), "/shop": shop("Shop"), "/book": book("Book") }));
  return found.issues.map((issue) => `${issue.key} ${issue.pages.join()}`).sort();
};
const part = (address, words) => (name) => `<title>${name}</title><meta name="description" content="d">${address}<main>${words}</main>`;
const mainOf = (name) => `<link rel="canonical" href="${name}" />`;
check("a store without products yet and a short booking page are no fault, and their main address without a host is this very website", same(await partsOf(part(mainOf("/shop"), "<h1>Maple</h1>"), part(mainOf("/book"), "<h1>Maple</h1>")), []), (await partsOf(part(mainOf("/shop"), "<h1>Maple</h1>"), part(mainOf("/book"), "<h1>Maple</h1>"))).join());
check("a store whose words are really gone, or that names another website, is still called out", same(await partsOf(part(mainOf("/shop"), ""), part(mainOf("https://other.example.com/book"), "<h1>Maple</h1>")), ["headline_missing /shop", "main_address_wrong /book", "words_missing /shop"]) && (await partsOf(part("", "<h1>Maple</h1>"))).includes("main_address_missing /shop,/book"));
const text = fs.readFileSync("supabase/migrations/147_business_seo_operations_foundation.sql", "utf8");
check("the database accepts every kind of finding", bare.issues.every((issue) => text.includes(`'${issue.category}'`) && text.includes(`'${issue.severity}'`)) && new Set(ISSUE_KEYS).size === ISSUE_KEYS.length);

// 4. A page for each service: only from the client's own words
const roof = "We check the whole roof, not only the leak: most repairs take one day.\nPhotos before and after\nWritten price first\nYou always know the price before we start, and we clean up after ourselves every single day.";
const gutters = "We clean, repair and replace gutters on homes and small shops, and we take the old ones away. A normal house takes us half a day, and rain moves the date at no cost.";
const typed = serviceDetailsToText({ "Roof repair": roof, Gutters: gutters, "Old service": gutters, Empty: "  " });
check("what is typed in the boxes comes back exactly as typed", same(serviceDetailsFromText(typed), { "Roof repair": roof, Gutters: gutters, "Old service": gutters }) && serviceDetailsFromText(serviceDetailsToText({ A: "one \n" })).A === "one \n");
const report = serviceDetailsReportText(typed, ["roof repair", "Gutters"]);
check("the signed report gets one line per service on the list, and no line can start a new field", report.split("\n").length === 2 && !report.includes(":") && report.startsWith("roof repair = We check") && !report.includes("Old service") && RESERVED_REPORT_LABELS.includes(SERVICE_DETAILS_LABEL));
const details = parseServiceDetails(report);
check("the planner reads them back, colons and lines included", same(details, [{ service: "roof repair", text: roof }, { service: "Gutters", text: gutters }]), JSON.stringify(details));
check("links and code in the details never reach a page", parseServiceDetails("A = see https://bad.example now\nB = <b>bold</b> words").every((entry) => entry.service === "B" && !/[<>]/.test(entry.text)));
const cards = [{ title: "Roof repair", description: "Leaks & storm damage." }, { title: "Gutters", description: "" }, { title: "Inspections", description: "" }];
const growth = { website_template: "business-v2", product_tier_key: "growth", service_details: [...details, { service: "Inspections", text: "Too short." }] };
check("a service gets a page only when there is enough to say", same(chooseServicePages(growth, cards).map((entry) => entry.path), ["/service/roof-repair/", "/service/gutters/"]) && MIN_DETAIL_WORDS === 25);
check("only from Growth up, and only on the multi-page website", ["intelligence", "enterprise"].every((tier) => chooseServicePages({ ...growth, product_tier_key: tier }, cards).length === 2) && [{ product_tier_key: "starter" }, { product_tier_key: "other" }, { website_template: undefined }].every((change) => chooseServicePages({ ...growth, ...change }, cards).length === 0));
check("odd names still give a safe address, and two alike never share one", same(chooseServicePages({ ...growth, service_details: ["Caf\u00e9 & Cr\u00e8me!", "Cafe and creme", "\u5c4b\u6839", "../../x"].map((service) => ({ service, text: gutters })) }, ["Caf\u00e9 & Cr\u00e8me!", "Cafe and creme", "\u5c4b\u6839", "../../x"].map((title) => ({ title }))).map((entry) => entry.path), ["/service/cafe-and-creme/", "/service/cafe-and-creme-2/", "/service/service-3/", "/service/x/"]));
check("only an address of that one shape can be a link on a card", isServicePath("/service/roof-repair/") && ["/service/", "//evil.example/", "/service/../x/", "/service/a b/", "https://evil.example/service/a/", "/service/a/b/", null].every((value) => !isServicePath(value)));
const chosen = chooseServicePages(growth, cards);
const servicePage = (over = {}) => servicePageHtml({ page: chosen[0], all: cards.map((card, index) => ({ ...card, page: chosen.find((entry) => entry.index === index)?.path })), business: { name: "Maple & <Oak>", serviceArea: "Chico, California", phone: "(555) 010-2000", email: "hello@example.com" }, primaryCta: "Ask \"us\"", options: { theme_key: "warm_earth" }, origin: "https://maple.com", listed: true, ...over });
const roofPage = servicePage();
const said = readPage(roofPage);
check("the page has its own title, headline, description, words, list and links", roofPage.includes("<title>Roof repair in Chico, California | Maple &amp; &lt;Oak&gt;</title>") && roofPage.includes("<h1>Roof repair</h1>") && roofPage.includes("<li>Written price first</li>") && roofPage.includes('<a href="/service/gutters/">Gutters</a>') && !roofPage.includes("Inspections") && roofPage.includes('href="/contact.html">Ask &quot;us&quot;') && said.words > 60);
check("it wears the client's colors, names its main address, and tells search engines which service it is", roofPage.includes('data-theme="warm_earth"') && roofPage.includes('<link rel="canonical" href="https://maple.com/service/roof-repair/" />') && (() => { const data = JSON.parse(/ld\+json">([\s\S]*?)<\/script>/.exec(roofPage)[1]); return data["@type"] === "Service" && data.name === "Roof repair" && data.provider.name === "Maple & <Oak>" && !("@context" in data.provider); })());
check("a hidden website keeps these pages out of search too", (() => { const html = servicePage({ listed: false, options: { seo: false } }); return html.includes('content="noindex, nofollow"') && !html.includes("canonical"); })());
check("a long list of towns stays out of the title", servicePage({ business: { name: "Oak", serviceArea: "Chico, Paradise, Oroville, Durham, Orland and every town around them" } }).includes("<title>Roof repair | Oak</title>"));

// 5. The real functions
const business = { name: "Maple & Oak", type: "Roofing", contact_phone: "(555) 010-2000", contact_email: "hello@example.com", service_area: "Chico, California" };
const plan = { website_template: "business-v2", business, services: ["Roof repair", "Gutters"], information_architecture: { pages: ["Home", "Services", "About", "Contact"] } };
const domain = { custom_domain: "maple.com" };
const scenarios = [
  { name: "free address", plan, steps: [{ run: "build" }, { run: "check" }, { run: "build", fault: { netlify: 503 } }] },
  { name: "own domain", plan, site: domain, locations: [{ id: "l1", city: "Chico", seo_slug: "chico", phone: "(555) 010-3000" }, { id: "l2", city: "Paradise", seo_slug: "paradise", phone: "(555) 010-4000" }, { id: "l3", city: "Durham", seo_slug: "draft" }], steps: [{ run: "build" }] },
  { name: "starter", plan: { ...plan, product_tier_key: "starter" }, site: domain, steps: [{ run: "build" }, { run: "check" }] },
  { name: "one page", plan: { ...plan, website_template: undefined }, site: domain, steps: [{ run: "build" }, { run: "check" }] },
  { name: "goes hidden", plan, site: domain, steps: [{ run: "build" }, { run: "build", plan: { site_options: { seo: false } } }, { run: "check" }] },
  { name: "findings", plan, site: domain, steps: [
    { run: "build" }, { run: "check", fault: { closed: ["/about.html"], replace: ["<h1", "<h2"] } }, { run: "check", fault: { closed: ["/about.html"], replace: ["<h1", "<h2"] } },
    { run: "check" }, { run: "check", ignore: "headline_missing", fault: { replace: ["<h1", "<h2"] } }, { run: "check", broken: "business_seo_issues" }] },
  { name: "service pages", plan: { ...plan, services: ["Roof repair", "Gutters", "Inspections"], service_details: details }, site: domain, steps: [{ run: "build" }, { run: "check" }, { run: "build", plan: { services: ["Gutters"] } }, { run: "build", plan: { product_tier_key: "starter" } }] },
  { name: "domain later, with service pages, shop and booking", plan: { ...plan, service_details: details }, steps: [{ run: "build" }, { run: "website_project_seo_refresh", site: domain, alsoListed: ["/shop", "/book"] }] },
  { name: "pictures", plan: { ...plan, service_details: details }, locations: [{ id: "l1", city: "Chico", seo_slug: "chico", phone: "(555) 010-3000" }, { id: "l2", city: "Paradise", seo_slug: "paradise", phone: "(555) 010-4000" }], steps: [
    { run: "build", pictures: { photos: ["public/share.jpg"], logo: "public/app-icon.png" } }, { run: "website_project_seo_refresh", site: domain }, { run: "build", pictures: { logo: "public/app-icon.png" } }, { run: "build", pictures: {} }] },
  { name: "domain comes later", plan, steps: [{ run: "build" }, { run: "website_project_seo_refresh", site: domain }, { run: "website_project_seo_production_check" }] },
];
const { results, stderr } = runSearchScenarios(scenarios);
check("every scenario ran", results.size === scenarios.length, stderr);
if (results.size === scenarios.length) {
  const at = (name, step = 0) => results.get(name)[step];
  const locs = (files) => [...(files["sitemap.xml"] || "").matchAll(/<loc>([^<]+)</g)].map((match) => match[1]);
  const open = (result) => result.issues.filter((issue) => issue.status === "open").map((issue) => issue.issue_key).sort();
  const free = at("free address");
  check("a new website has its services, area and contact details in the saved pages", free.status === 200 && free.files["services.html"].includes("<h3>Roof repair</h3>") && free.files["contact.html"].includes("tel:5550102000") && free.files["about.html"].includes("About Maple &amp; Oak"), JSON.stringify(free.body));
  check("it has a site map of all four pages and no main address on the free address", locs(free.files).length === 4 && !Object.values(free.files).some((html) => html.includes('rel="canonical"')));
  check("the monthly check finds nothing wrong with a new website and saves that for the client", at("free address", 1).body.result?.healthy && open(at("free address", 1)).length === 0 && at("free address", 1).artifacts.length === 3 && at("free address", 1).artifacts.every((row) => row.status === "published" && row.last_verified_at && row.metadata.pages_checked.length === 4), JSON.stringify(at("free address", 1).body));
  check("when Netlify does not answer the build stops and tries again, it does not guess an address", at("free address", 2).status === 500);
  const owned = at("own domain").files;
  check("on the client's own domain every page states its address, and live area pages are listed", ["", "services.html", "about.html", "contact.html"].every((file) => owned[file || "index.html"].includes(`<link rel="canonical" href="https://maple.com/${file}" />`)) && locs(owned).includes("https://maple.com/locations/chico/") && !locs(owned).some((loc) => loc.includes("draft")));
  check("a page that is not in the plan is not listed", !locs(at("starter").files).some((loc) => loc.includes("about")) && open(at("starter", 1)).length === 0, open(at("starter", 1)).join());
  check("the one-page website gets the same care", same(locs(at("one page").files), ["https://maple.com/"]) && at("one page").files["index.html"].includes("<h3>Roof repair</h3>") && open(at("one page", 1)).length === 0, open(at("one page", 1)).join());
  const own = at("service pages");
  check("the real builder writes a page per described service, links the cards to them and lists them for search engines", Boolean(own.files["service/roof-repair/index.html"] && own.files["service/gutters/index.html"]) && !own.files["service/inspections/index.html"]
    && ["index.html", "services.html"].every((file) => own.files[file].includes('<h3><a href="/service/roof-repair/">Roof repair</a></h3>') && own.files[file].includes("<h3>Inspections</h3>")) && own.files["site.config.js"].includes('"page": "/service/gutters/"')
    && locs(own.files).filter((loc) => loc.startsWith("https://maple.com/service/")).length === 2, Object.keys(own.files).join());
  check("the search check reads them and finds nothing wrong", at("service pages", 1).body.result?.healthy && open(at("service pages", 1)).length === 0, open(at("service pages", 1)).join());
  check("a service that is taken off the list loses its page, the others stay", !at("service pages", 2).files["service/roof-repair/index.html"] && Boolean(at("service pages", 2).files["service/gutters/index.html"]));
  check("after a move to Starter no such page or link is left", !Object.keys(at("service pages", 3).files).some((file) => file.startsWith("service/")) && !at("service pages", 3).files["index.html"].includes("/service/") && !locs(at("service pages", 3).files).some((loc) => loc.includes("/service/")));
  const hidden = at("goes hidden", 1).files;
  check("a client who asks to stay out of search loses the site map and main address, and crawlers may still read the tag that says so", locs(hidden).length === 0 && hidden["index.html"].includes('content="noindex, nofollow"') && !hidden["index.html"].includes('rel="canonical"') && !robotsBlocks(hidden["robots.txt"]));
  check("and the check shows that as a setting, not a fault", at("goes hidden", 2).body.result?.listed === false && open(at("goes hidden", 2)).length === 0 && at("goes hidden", 2).artifacts.find((row) => row.artifact_type === "sitemap").metadata.listed === false, open(at("goes hidden", 2)).join());
  check("real faults are saved with the page they are on", same(open(at("findings", 1)), ["headline_missing", "page_closed"]) && same(at("findings", 1).issues.find((row) => row.issue_key === "page_closed").evidence.pages, ["/about.html"]), open(at("findings", 1)).join());
  check("a second look updates them instead of adding copies", at("findings", 2).issues.length === 2);
  check("fixed faults are closed", open(at("findings", 3)).length === 0 && at("findings", 3).issues.every((row) => row.status === "resolved" && row.resolved_at));
  check("one that was put aside stays aside", at("findings", 4).issues.find((row) => row.issue_key === "headline_missing").status === "ignored");
  check("when saving fails the check still counts, and says it was not saved", at("findings", 5).status === 200 && at("findings", 5).body.result.saved_for_client === false);
  const whole = at("domain later, with service pages, shop and booking", 1);
  check("an update keeps every page on the site map: service pages, shop and booking too, all on the new domain", whole.status === 200 && same(locs(whole.files).map((loc) => loc.replace("https://maple.com", "")).sort(), ["/", "/about.html", "/book", "/contact.html", "/service/gutters/", "/service/roof-repair/", "/services.html", "/shop"]) && whole.files["service/roof-repair/index.html"].includes('href="https://maple.com/service/roof-repair/"'), JSON.stringify([whole.body, locs(whole.files)]));
  const pictureOf = (step) => { const { files, names } = at("pictures", step); return Object.entries(files).filter(([name]) => name.endsWith(".html") && !["privacy.html", "terms.html", "accessibility.html"].includes(name)).map(([name, html]) => [name, /og:image" content="([^"]+)"/.exec(html)?.[1] ?? "", names]); };
  const everyPage = (step, wanted) => { const found = pictureOf(step); return found.length === 8 && found.every(([, address, names]) => address === wanted && (!address || names.includes(new URL(address).pathname.slice(1)))); };
  check("every page names the client's own photo for shared links, and the photo is really there", everyPage(0, "https://maple-street.netlify.app/gallery/work-01.jpg"), JSON.stringify(pictureOf(0).map(([name, address]) => [name, address])));
  check("the monthly update keeps the picture and moves it to the new domain", everyPage(1, "https://maple.com/gallery/work-01.jpg"), JSON.stringify(pictureOf(1).map(([name, address]) => [name, address])));
  check("photos taken away: the logo takes over, and without any picture nothing is named", everyPage(2, "https://maple.com/brand/logo.png") && everyPage(3, ""), JSON.stringify([2, 3].map((step) => pictureOf(step).map(([name, address]) => [name, address]))));
  const later = at("domain comes later", 1);
  check("the SEO update lists every page on the new domain and moves the main address there", later.status === 200 && locs(later.files).length === 4 && locs(later.files).every((loc) => loc.startsWith("https://maple.com/")) && later.files["services.html"].includes('href="https://maple.com/services.html"'), JSON.stringify(later.body));
  check("publishing it keeps the client's address, so the contact form and visit counts keep working", at("domain comes later", 2).status === 200 && at("domain comes later", 2).config.production_url === "https://maple.com", JSON.stringify(at("domain comes later", 2).body));
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll search checks passed (offline).");
process.exit(failures ? 1 : 0);

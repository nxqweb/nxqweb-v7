// Can Google and AI assistants read a client's website? Offline: the page words, the site map, robots.txt, the main address and the monthly search check,
// then the REAL builder, SEO and maintenance functions against a pretend GitHub, Netlify and database (scripts/lib/search-worker-harness.mjs).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { applyPageText, finishPageBase64 } from "../supabase/functions/_shared/page-text.mjs";
import { applyMainAddress, isOwnDomain, originFromNetlifySite, robotsText, siteMap, siteOrigin, sitePaths } from "../supabase/functions/_shared/search-files.mjs";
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
const text = fs.readFileSync("supabase/migrations/147_business_seo_operations_foundation.sql", "utf8");
check("the database accepts every kind of finding", bare.issues.every((issue) => text.includes(`'${issue.category}'`) && text.includes(`'${issue.severity}'`)) && new Set(ISSUE_KEYS).size === ISSUE_KEYS.length);

// 4. The real functions
const business = { name: "Maple & Oak", type: "Roofing", contact_phone: "(555) 010-2000", contact_email: "hello@example.com", service_area: "Chico, California" };
const plan = { website_template: "business-v2", business, services: ["Roof repair", "Gutters"], information_architecture: { pages: ["Home", "Services", "About", "Contact"] } };
const domain = { custom_domain: "maple.com" };
const scenarios = [
  { name: "free address", plan, steps: [{ run: "build" }, { run: "check" }, { run: "build", fault: { netlify: 503 } }] },
  { name: "own domain", plan, site: domain, locations: [{ project_id: "project-1", canonical_path: "/locations/chico/", status: "published" }, { project_id: "project-1", canonical_path: "/locations/draft/", status: "draft" }], steps: [{ run: "build" }] },
  { name: "starter", plan: { ...plan, product_tier_key: "starter" }, site: domain, steps: [{ run: "build" }, { run: "check" }] },
  { name: "one page", plan: { ...plan, website_template: undefined }, site: domain, steps: [{ run: "build" }, { run: "check" }] },
  { name: "goes hidden", plan, site: domain, steps: [{ run: "build" }, { run: "build", plan: { site_options: { seo: false } } }, { run: "check" }] },
  { name: "findings", plan, site: domain, steps: [
    { run: "build" }, { run: "check", fault: { closed: ["/about.html"], replace: ["<h1", "<h2"] } }, { run: "check", fault: { closed: ["/about.html"], replace: ["<h1", "<h2"] } },
    { run: "check" }, { run: "check", ignore: "headline_missing", fault: { replace: ["<h1", "<h2"] } }, { run: "check", broken: "business_seo_issues" }] },
  { name: "domain comes later", plan, steps: [{ run: "build" }, { run: "website_project_seo_refresh", site: domain }, { run: "website_project_seo_production_check" }] },
];
const harness = path.resolve("scripts/lib/search-worker-harness.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "search-run-"));
const map = path.join(dir, "import-map.json");
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
const run = spawnSync(deno, ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
fs.rmSync(dir, { recursive: true, force: true });
const results = new Map(run.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line)).map((item) => [item.name, item.runs]));
check("every scenario ran", results.size === scenarios.length, run.stderr.slice(0, 900));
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
  const hidden = at("goes hidden", 1).files;
  check("a client who asks to stay out of search loses the site map and main address, and crawlers may still read the tag that says so", locs(hidden).length === 0 && hidden["index.html"].includes('content="noindex, nofollow"') && !hidden["index.html"].includes('rel="canonical"') && !robotsBlocks(hidden["robots.txt"]));
  check("and the check shows that as a setting, not a fault", at("goes hidden", 2).body.result?.listed === false && open(at("goes hidden", 2)).length === 0 && at("goes hidden", 2).artifacts.find((row) => row.artifact_type === "sitemap").metadata.listed === false, open(at("goes hidden", 2)).join());
  check("real faults are saved with the page they are on", same(open(at("findings", 1)), ["headline_missing", "page_closed"]) && same(at("findings", 1).issues.find((row) => row.issue_key === "page_closed").evidence.pages, ["/about.html"]), open(at("findings", 1)).join());
  check("a second look updates them instead of adding copies", at("findings", 2).issues.length === 2);
  check("fixed faults are closed", open(at("findings", 3)).length === 0 && at("findings", 3).issues.every((row) => row.status === "resolved" && row.resolved_at));
  check("one that was put aside stays aside", at("findings", 4).issues.find((row) => row.issue_key === "headline_missing").status === "ignored");
  check("when saving fails the check still counts, and says it was not saved", at("findings", 5).status === 200 && at("findings", 5).body.result.saved_for_client === false);
  const later = at("domain comes later", 1);
  check("the SEO update lists every page on the new domain and moves the main address there", later.status === 200 && locs(later.files).length === 4 && locs(later.files).every((loc) => loc.startsWith("https://maple.com/")) && later.files["services.html"].includes('href="https://maple.com/services.html"'), JSON.stringify(later.body));
  check("publishing it keeps the client's address, so the contact form and visit counts keep working", at("domain comes later", 2).status === 200 && at("domain comes later", 2).config.production_url === "https://maple.com", JSON.stringify(at("domain comes later", 2).body));
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll search checks passed (offline).");
process.exit(failures ? 1 : 0);

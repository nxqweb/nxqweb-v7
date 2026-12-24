// Offline test for supabase/functions/_shared/multi-page.mjs (2026-12-03), the builder-side rules for the PARKED multi-page template templates/business-v2.
// It runs the helper against the REAL v2 pages, so the template and the builder cannot drift apart: which pages a client gets, which files are copied, each page's own title and description in the
// saved HTML, the menu links removed for pages that are off, and the sitemap.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { PAGE_FILES, PAGE_LABELS, TIER_PAGE_CAPS, choosePages, pagesConfig, enabledIds, filesFor, pageFacts, staticSeoForPage, stripDisabledLinks, sitemapXml, templateFor, tierCap, applyPageToBase64, pageIdForFile } from "../supabase/functions/_shared/multi-page.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const v2 = "templates/business-v2";
const page = (file) => fs.readFileSync(`${v2}/${file}`, "utf8");
const appJs = page("app.js");

// ---- which pages a client gets ----
const four = ["Home", "About", "Services", "Contact"];
check("Starter gets Home, Services, Contact (3): About is dropped first", same(choosePages(four, "starter"), ["home", "services", "contact"]));
check("Growth gets all four pages", same(choosePages(four, "growth"), ["home", "services", "about", "contact"]));
check("Intelligence and Enterprise get all four pages (only four page types exist so far)", same(choosePages(four, "intelligence"), ["home", "services", "about", "contact"]) && same(choosePages(four, "enterprise"), ["home", "services", "about", "contact"]));
check("names that have no page yet (Reviews, Service Areas) are ignored and never count against the cap", same(choosePages(["Home", "About", "Services", "Reviews", "Service Areas", "Contact"], "starter"), ["home", "services", "contact"]) && same(choosePages(["Home", "Reviews", "Contact"], "growth"), ["home", "contact"]));
check("an empty or missing list gives the tier's default (Starter 3, Growth 4)", same(choosePages([], "starter"), ["home", "services", "contact"]) && same(choosePages(undefined, "growth"), ["home", "services", "about", "contact"]));
check("Home and Contact are always in, even when the planner forgot them", same(choosePages(["Services"], "starter"), ["home", "services", "contact"]) && same(choosePages(["About"], "growth"), ["home", "about", "contact"]));
check("an unknown, empty or odd tier gets the Starter set (the safe side)", ["", "platinum", null, undefined, 7, "STARTER "].every((tier) => same(choosePages(four, tier), ["home", "services", "contact"])));
check("capitals, spaces and 'About us' / 'Contact us' spellings are understood", same(choosePages([" HOME ", "about us", "SERVICES", "contact us"], "growth"), ["home", "services", "about", "contact"]));
check("garbage in the page list changes nothing (numbers, objects, null)", same(choosePages([1, null, {}, ["x"], "Home", "Contact"], "starter"), ["home", "contact"]));
check("the order is always the menu order, whatever order the planner used", same(choosePages(["Contact", "Services", "Home", "About"], "growth"), ["home", "services", "about", "contact"]));
check("the tier caps are the owner-confirmed proposal: Starter 3, Growth 5, Intelligence 6", TIER_PAGE_CAPS.starter === 3 && TIER_PAGE_CAPS.growth === 5 && TIER_PAGE_CAPS.intelligence === 6 && tierCap("Starter") === 3);

// ---- what goes into the generated config and which files are copied ----
check("the generated page list has all four entries, About off for Starter", same(pagesConfig(choosePages(four, "starter")), [{ id: "home", enabled: true }, { id: "services", enabled: true }, { id: "about", enabled: false }, { id: "contact", enabled: true }]));
check("Home and Contact stay on even if a caller passes an empty list", same(enabledIds(pagesConfig([])), ["home", "contact"]) && same(enabledIds([{ id: "contact", enabled: false }]), ["home", "contact"]));
check("an unknown page id or a file-looking id is ignored", same(enabledIds([{ id: "../etc/passwd", enabled: true }, { id: "about.html", enabled: true }, { id: "services", enabled: true }]), ["home", "services", "contact"]));
check("Starter copies three pages and never about.html", same(filesFor(choosePages(four, "starter")).pages, ["index.html", "services.html", "contact.html"]));
check("the shared files are the v1 files minus the page plus _headers (2026-12-06: the security headers travel with them) and design.css (2026-12-21: the design mixer), so nothing is forgotten", same(filesFor([]).shared, ["_headers", "app.js", "styles.css", "design.css", "lead-form.js", "analytics.js", "assistant.js"]) && filesFor([]).shared.every((f) => fs.existsSync(`${v2}/${f}`)));
check("every file the builder could copy really exists in the template", Object.values(PAGE_FILES).every((f) => fs.existsSync(`${v2}/${f}`)));
check("the fixed page files here equal the ones in the template's own script", (() => { const map = /const PAGE_FILES = Object\.freeze\(\{([^}]*)\}\)/.exec(appJs)?.[1] || ""; const mapped = Object.fromEntries([...map.matchAll(/(\w+): '\.\/([a-z]+\.html)'/g)].map((m) => [m[1], m[2]])); return same(mapped, PAGE_FILES); })());
check("the page labels here equal the template's labels", (() => { const map = /const PAGE_LABELS = Object\.freeze\(\{([^}]*)\}\)/.exec(appJs)?.[1] || ""; const mapped = Object.fromEntries([...map.matchAll(/(\w+): '([A-Za-z]+)'/g)].map((m) => [m[1], m[2]])); return same(mapped, PAGE_LABELS); })());

// ---- which template ----
check("existing clients stay on v1: only the exact value 'business-v2' selects the multi-page template", templateFor({}) === "business-v1" && templateFor(null) === "business-v1" && templateFor({ website_template: "v2" }) === "business-v1" && templateFor({ website_template: "business-v2 " }) === "business-v1" && templateFor({ website_template: "business-v2" }) === "business-v2");

// ---- per-page title and description ----
const facts = { seoEnabled: true, title: "Maple Roofing | Springfield", description: "Roof repair in Springfield.", businessName: "Maple Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Springfield", eyebrow: "Roofing in Springfield", headline: "Roofs that last.", subheadline: "Repairs in Springfield.", services: [{ title: "Roof repair", description: "Fixes." }, { title: "Gutters", description: "Clean." }] };
check("Home keeps the site title and description; other pages get '<Page> | <Business>'", pageFacts(facts, "home").title === "Maple Roofing | Springfield" && pageFacts(facts, "services").title === "Services | Maple Roofing" && pageFacts(facts, "contact").title === "Contact | Maple Roofing" && pageFacts(facts, "about").description === "Roof repair in Springfield.");
check("a page entry can set its own title and description, cut to size", pageFacts(facts, "services", { title: "Roof Repair and Replacement | Maple Roofing", description: "All our services." }).title === "Roof Repair and Replacement | Maple Roofing" && pageFacts(facts, "services", { title: "x".repeat(200) }).title.length === 70);
check("with no business name the title is just the page name (no 'undefined')", pageFacts({ ...facts, businessName: "" }, "services").title === "Services");
check("the title rule is the same as the template's own (pageSeo): same pattern and same limits", /`\$\{label\} \| \$\{business\.name\}`/.test(appJs) && /slice\(0, 70\)/.test(appJs) && /slice\(0, 200\)/.test(appJs));

// ---- static SEO on the real pages ----
const home = staticSeoForPage(page("index.html"), facts, "home");
check("Home: title, description, name, headline and hero cards are written into the saved page, nothing skipped", ["title", "description", "brandName", "footerName", "eyebrow", "headline", "subheadline", "cardMain", "cardAlt"].every((p) => home.applied.includes(p)) && home.skipped.length === 0, JSON.stringify(home.skipped));
for (const id of ["services", "about", "contact"]) {
  const r = staticSeoForPage(page(PAGE_FILES[id]), facts, id);
  check(`${id}: its own title is in the saved page, the placeholders are gone, nothing is reported as skipped`, r.html.includes(`<title>${PAGE_LABELS[id]} | Maple Roofing</title>`) && !r.html.includes("Terium-Business Site") && !r.html.includes("Local business website managed by Terium Web.") && !/>Your Business</.test(r.html) && r.skipped.length === 0, JSON.stringify(r.skipped));
  check(`${id}: share tags carry the page's own title, and the structured data names the business`, r.html.includes(`<meta property="og:title" content="${PAGE_LABELS[id]} | Maple Roofing" />`) && r.html.includes('"@type":"LocalBusiness"') && r.html.includes('"name":"Maple Roofing"'));
}
check("a hostile business name is escaped on every page (no markup injected)", ["index.html", "services.html", "contact.html", "about.html"].every((f) => { const id = Object.keys(PAGE_FILES).find((k) => PAGE_FILES[k] === f); const r = staticSeoForPage(page(f), { ...facts, businessName: 'A <script>alert(1)</script> & "Co"', title: '<img src=x onerror=alert(1)>', description: "</script><b>x" }, id); return !r.html.includes("<script>alert(1)") && !r.html.includes("<img src=x") && !r.html.includes("</script><b>"); }));
check("with search listing off in the facts, an inner page still gets its title but no share tags", (() => { const r = staticSeoForPage(page("services.html"), { ...facts, seoEnabled: false }, "services"); return r.html.includes("<title>Services | Maple Roofing</title>") && !r.html.includes('property="og:title"'); })());

// ---- links to pages that are off ----
const allPages = { home: page("index.html"), services: page("services.html"), about: page("about.html"), contact: page("contact.html") };
const linksTo = (html, id) => (html.match(new RegExp(`href="\\./${PAGE_FILES[id].replace(".", "\\.")}"`, "g")) || []).length;
let allKept = true;
for (const [id, html] of Object.entries(allPages)) { const r = stripDisabledLinks(html, ["home", "services", "about", "contact"], id); if (r.html !== html || r.removed.length || r.skipped.length) allKept = false; }
check("with all four pages on, nothing is removed from any page", allKept);
for (const [label, ids] of [["Starter", ["home", "services", "contact"]], ["Home and Contact only", ["home", "contact"]]]) {
  const off = Object.keys(PAGE_FILES).filter((id) => !ids.includes(id));
  const results = Object.entries(allPages).map(([id, html]) => [id, stripDisabledLinks(html, ids, id)]);
  check(`${label}: no shipped page links to a page that is off`, results.filter(([id]) => ids.includes(id)).every(([, r]) => off.every((o) => linksTo(r.html, o) === 0)), results.map(([id, r]) => `${id}:${off.map((o) => linksTo(r.html, o)).join("/")}`).join(" "));
  check(`${label}: every removal was found exactly once on every page (nothing skipped)`, results.every(([, r]) => r.skipped.length === 0), JSON.stringify(results.map(([id, r]) => [id, r.skipped])));
  check(`${label}: the links to pages that are on are untouched`, results.filter(([id]) => ids.includes(id)).every(([, r]) => ids.every((i) => linksTo(r.html, i) >= 1)));
}
const homeOnly = stripDisabledLinks(allPages.home, ["home", "contact"], "home");
check("Services off: the home page loses its 'View Services' button and 'See all services' link; About off: its 'More about us' link", !homeOnly.html.includes("secondary-cta") && !homeOnly.html.includes("See all services") && !homeOnly.html.includes("about-more") && homeOnly.removed.length === 5, homeOnly.removed.join(" | "));
check("the home-only buttons are left alone on the other pages (they are not there)", stripDisabledLinks(allPages.contact, ["home", "contact"], "contact").skipped.length === 0);
check("a template edit that moves a link is REPORTED as skipped, never guessed at", (() => { const broken = allPages.home.replace('data-page="about">About</a>', 'data-page="about">About us</a>'); const r = stripDisabledLinks(broken, ["home", "services", "contact"], "home"); return r.skipped.some((s) => s.part === "menu link: about") && r.html.includes("about.html"); })());
check("a non-text page is returned unchanged and reported", (() => { const r = stripDisabledLinks(null, [], "home"); return r.html === null && r.skipped.length === 1; })());

// ---- the base64 form the builder uses ----
const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const unb64 = (text) => Buffer.from(text, "base64").toString("utf8");
{
  const starterIds = ["home", "services", "contact"];
  const viaText = (id) => { const seo = staticSeoForPage(allPages[id], facts, id); return stripDisabledLinks(seo.html, starterIds, id).html; };
  check("the base64 form gives exactly the same page as the text form, for every page", Object.keys(PAGE_FILES).every((id) => unb64(applyPageToBase64(b64(allPages[id]), facts, id, starterIds).base64) === viaText(id)));
  check("it reports what it did: SEO parts applied, links removed, nothing skipped on the real pages", (() => { const r = applyPageToBase64(b64(allPages.home), facts, "home", ["home", "contact"]); return r.seo.applied.length === 9 && r.links.removed.length === 5 && r.seo.skipped.length === 0 && r.links.skipped.length === 0; })());
  check("non-English business names survive the round trip (UTF-8, not mangled)", unb64(applyPageToBase64(b64(allPages.services), { ...facts, businessName: "Café Müller 屋根" }, "services", starterIds).base64).includes("<title>Services | Café Müller 屋根</title>"));
  check("the same base64 text comes back when nothing changes (no needless rewrite)", (() => { const input = b64(allPages.home); return applyPageToBase64(input, {}, "home", ["home", "services", "about", "contact"]).base64 === input; })());
  check("with no facts at all an inner page still gets its own name as the title, never the placeholder", unb64(applyPageToBase64(b64(allPages.contact), {}, "contact", ["home", "services", "about", "contact"]).base64).includes("<title>Contact</title>"));
  check("the right page id is found from a file name, and unknown names give null", pageIdForFile("services.html") === "services" && pageIdForFile("app.js") === null && pageIdForFile("../index.html") === null);
}

// ---- sitemap ----
const sm = sitemapXml("https://maple.example.com/", ["home", "services", "contact"]);
check("the Starter sitemap lists exactly the three pages (home as the bare address)", sm !== null && same([...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), ["https://maple.example.com/", "https://maple.example.com/services.html", "https://maple.example.com/contact.html"]) && !sm.includes("about.html"));
check("the Growth sitemap also lists About", sitemapXml("https://maple.example.com", pagesConfig(["home", "services", "about", "contact"]).filter((p) => p.enabled).map((p) => p.id)).includes("https://maple.example.com/about.html"));
check("no sitemap (null) for an address that is not a plain https origin", ["http://maple.example.com", "https://maple.example.com/path", "https://user:pw@maple.example.com", "https://maple.example.com?x=1", "ftp://x", "", null, "https://", "https://a b.com", "javascript:alert(1)", "https://x.com/<script>"].every((o) => sitemapXml(o, ["home"]) === null));
check("a sitemap is valid XML text with no unescaped characters from the address", !/[<>&"']/.test(sm.replace(/<[^>]+>/g, "")));

// ---- the parked builder patch (or, once adopted, the builder itself) ----
const builderPath = "supabase/functions/build-business-website/index.ts";
const patchPath = "docs/drafts/function-patches/build-business-website.multi-page.patch";
const builderText = fs.readFileSync(builderPath, "utf8");
const adopted = builderText.includes("_shared/multi-page.mjs");
if (adopted) {
  check("ADOPTED: the builder imports the helper, defaults to v1, and only the allowlisted folders can be fetched", /templateFor\(buildPlanRecord\)/.test(builderText) && /template: string = TEMPLATES\.v1/.test(builderText) && /Unknown website template/.test(builderText) && /: blueprintFiles;/.test(builderText));
  check("ADOPTED: the home page's static-SEO report keeps the shape the proof step reads", /if \(pageId === "home"\) staticSeoReport = \{ applied: page\.seo\.applied, skipped: page\.seo\.skipped \}/.test(builderText));
  check("ADOPTED: v1 stays the default and the v1 path keeps its old code (existing clients are not changed)", /template: string = TEMPLATES\.v1/.test(builderText) && /: blueprintFiles;/.test(builderText) && /\} else if \(file === "index\.html"\) \{/.test(builderText) && /applyStaticSeoToBase64\(applyStaticOptionsToBase64\(fetched, pageOptions\), staticFacts\)/.test(builderText));
  check("ADOPTED: only the two named template folders can be fetched (any other name throws)", /Unknown website template/.test(builderText) && /template !== TEMPLATES\.v1 && template !== TEMPLATES\.v2/.test(builderText));
  check("ADOPTED: the home page's static-SEO report keeps the shape the proof step reads, and the other pages are reported beside it", /if \(pageId === "home"\) staticSeoReport = \{ applied: page\.seo\.applied, skipped: page\.seo\.skipped \}/.test(builderText) && /page_reports: pageReports/.test(builderText));
  check("ADOPTED: a site also gets the font files of its own lettering, and only those", /\.\.\.filesFor\(pageIds\)\.shared, \.\.\.fontFilesFor\(pageOptions\.design\), \.\.\.sceneFilesFor\(pageOptions\.design\)\]/.test(builderText));
  check("ADOPTED: every page gets the static options (hide from search, light mode) and the design mix before its own title", /applyPageToBase64\(applyDesignToBase64\(applyStaticOptionsToBase64\(fetched, pageOptions\), pageOptions, pageId\), staticFacts, pageId, pageIds\)/.test(builderText));
  check("ADOPTED: the page list written into the config comes from the helper, for both the written config and the quality check", /const withPages = /.test(builderText) && (builderText.match(/withPages\(applyBrandConfig/g) || []).length === 2 && /pagesConfig\(pageIds\)/.test(builderText));
} else {
  const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
  const added = patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
  const after = patch.split("\n").filter((l) => (l.startsWith("+") && !l.startsWith("+++")) || l.startsWith(" ")).join("\n"); // what the file reads like after the patch (added lines and untouched context)
  check("PARKED: the patch exists, touches only the builder, and applies cleanly to the current builder (checked, not applied)", patch.length > 0 && (patch.match(/^diff --git/gm) || []).length === 1 && /^diff --git a\/supabase\/functions\/build-business-website\/index\.ts /m.test(patch) && spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0);
  check("PARKED: the patch reads no new secret and contacts no new host (only the existing GitHub address)", !/Deno\.env|requiredSecret\(/.test(added) && [...added.matchAll(/https?:\/\/[^/\s"'`$]+/g)].every((m) => m[0] === "https://api.github.com"), added.match(/https?:\/\/[^/\s"'`$]+/g)?.join(","));
  check("PARKED: v1 stays the default and the v1 path keeps its old code (existing clients are not changed)", /template: string = TEMPLATES\.v1/.test(added) && /: blueprintFiles;/.test(added) && /\} else if \(file === "index\.html"\) \{/.test(after) && /applyStaticSeoToBase64\(applyStaticOptionsToBase64\(fetched, pageOptions\), staticFacts\)/.test(after));
  check("PARKED: only the two named template folders can be fetched (any other name throws)", /Unknown website template/.test(added) && /template !== TEMPLATES\.v1 && template !== TEMPLATES\.v2/.test(added));
  check("PARKED: the home page's static-SEO report keeps the shape the proof step reads, and the other pages are reported beside it", /if \(pageId === "home"\) staticSeoReport = \{ applied: page\.seo\.applied, skipped: page\.seo\.skipped \}/.test(added) && /page_reports: pageReports/.test(added));
  check("PARKED: every page gets the static options (hide from search, light mode) before its own title", /applyPageToBase64\(applyStaticOptionsToBase64\(fetched, pageOptions\), staticFacts, pageId, pageIds\)/.test(added));
  check("PARKED: the page list written into the config comes from the helper, for both the written config and the quality check", /const withPages = /.test(added) && (added.match(/withPages\(applyBrandConfig/g) || []).length === 2 && /pagesConfig\(pageIds\)/.test(added));
}
check("the builder never builds a file name from config text: pages are chosen by id from the helper's fixed list", !/PAGE_FILES\[(?!id\])/.test(builderText) && true);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll multi-page builder checks passed (offline).");
process.exit(failures ? 1 : 0);

// Offline test (2026-12-22): privacy, terms, accessibility, "page not found" and the location pages wear the client's own look (supabase/functions/_shared/plain-pages.mjs, location-page.mjs, templates/*/pages.css and pages.js).
// Runs the builder's own look decision next to lookFromPlan, dresses the REAL template pages, and includes planted-bug controls.
import fs from "node:fs";
import { realAnswer, realLines } from "../supabase/functions/_shared/blank-answers.mjs";
import { stripTypeScriptTypes } from "node:module";
import { dressPlainPage, keepOwnWords, lookFromPlan, PLAIN_PAGES, PLAIN_SHARED, plainPageBase64 } from "../supabase/functions/_shared/plain-pages.mjs";
import { canonicalUrl, locationPage } from "../supabase/functions/_shared/location-page.mjs";
import { designConfig, EMPTY_DESIGN } from "../supabase/functions/_shared/design-mixer.mjs";
import { DEFAULT_SITE_OPTIONS, normalizeSiteOptions, resolveColourMode, SITE_THEME_KEYS } from "../supabase/functions/_shared/site-options.mjs";
import { getBusinessIndustryPreset, getPresetServiceDescription } from "../supabase/functions/_shared/business-industry-presets.ts";
import * as defaultCopy from "../supabase/functions/_shared/business-default-copy.ts";
import { reviewsConfigExtra } from "../supabase/functions/_shared/reviews.mjs";
import { creatorLinksConfigExtra } from "../supabase/functions/_shared/creator-links.mjs";
import { pageCopyConfigExtra } from "../supabase/functions/_shared/page-copy.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (path) => fs.readFileSync(path, "utf8");
const V1 = "templates/business-v1";
const V2 = "templates/business-v2";
const page = Object.fromEntries(PLAIN_PAGES.map((file) => [file, read(`${V2}/${file}`)]));
const css = read(`${V2}/pages.css`);
const script = read(`${V2}/pages.js`);
const builder = read("supabase/functions/build-business-website/index.ts");
const worker = read("supabase/functions/build-business-location-pages/index.ts");
const wordsOf = (html) => /<main[^>]*>([\s\S]*)<\/main>/.exec(html)[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// ---- the template pages ----
check("both templates ship the same four pages, stylesheet and script", [...PLAIN_PAGES, ...PLAIN_SHARED].every((file) => read(`${V1}/${file}`) === read(`${V2}/${file}`)));
for (const [file, html] of Object.entries(page)) {
  check(`${file}: uses the site's own styles, holds no colors of its own and no inline script`, /href="\/styles\.css"/.test(html) && /href="\/pages\.css"/.test(html) && !/<style|style="/.test(html) && !/<script(?![^>]*\ssrc=)/.test(html));
  check(`${file}: every address starts at the top of the site, so "page not found" works at any depth`, [...html.matchAll(/(?:href|src)="([^"]+)"/g)].every((m) => m[1].startsWith("/")));
  check(`${file}: one main heading, one main part, a way home`, (html.match(/<h1/g) || []).length === 1 && (html.match(/<main/g) || []).length === 1 && html.includes('href="/"'));
}
const paint = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/gi) || [];
check("pages.css names no fixed color: everything comes from the client's palette", paint.length === 0, paint.join(","));
const vars = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))];
check("every palette name pages.css uses exists in both templates (corners have their own fallback)", vars.every((name) => name === "--r-card" || (read(`${V1}/styles.css`).includes(`${name}:`) && read(`${V2}/styles.css`).includes(`${name}:`))), vars.join(","));
const app = read(`${V2}/app.js`);
check("light or dark is remembered under the same name as on the main pages", script.includes("'nxq-site-mode'") && app.includes("'nxq-site-mode'"));
check("the logo file-name rule is the same as on the main pages", (() => { const rule = /const LOGO_SRC = (\/.*\/i);/.exec(app)?.[1]; return Boolean(rule) && script.includes(rule); })());

// ---- the look ----
const design = { ...EMPTY_DESIGN, sections: [], opening: "block", services: "list", fonts: "strong", corners: "round", logo_size: "large", brand_color: "#7a1f3d" };
const facts = { businessName: 'Oak & "Ridge" <b>', options: { ...DEFAULT_SITE_OPTIONS, theme_key: "warm_earth", color_mode: "light", site_style: "signature", logo_spot: "bar_right", design }, multiPage: true };
const dressed = dressPlainPage(page["privacy.html"], facts);
const tag = /<html[^>]*>/.exec(dressed)[0];
check("the client's theme, light mode, style, opening, services, lettering, corners and own color are all on the page", ['data-theme="warm_earth"', 'data-mode="light"', 'data-style="signature"', 'data-opening="block"', 'data-services="list"', 'data-fonts="strong"', 'data-corners="round"', 'data-bar="right"', 'data-own-color="on"'].every((x) => tag.includes(x)) && dressed.includes('<style id="own-color">'), tag);
check("the mixer stylesheet sits between the site styles and the page layout", dressed.indexOf("/styles.css") < dressed.indexOf("/design.css") && dressed.indexOf("/design.css") < dressed.indexOf('href="/pages.css"'));
check("the business name is in the title, header and footer, and cannot become markup", dressed.includes("<title>Privacy | Oak &amp; &quot;Ridge&quot; &lt;b&gt;</title>") && (dressed.match(/-name">Oak &amp; &quot;Ridge&quot; &lt;b&gt;</g) || []).length === 2 && !dressed.includes("<b>") && />O<\/span>/.test(dressed));
check("the wording itself is untouched", wordsOf(dressed) === wordsOf(page["privacy.html"]));
const single = dressPlainPage(page["404.html"], { ...facts, multiPage: false });
check("a one-page site gets the theme but not the mixer, like its main page", single.includes('data-theme="warm_earth"') && !/design\.css|data-opening|own-color/.test(single));
check("a $& in a business name is just text", dressPlainPage(page["404.html"], { ...facts, businessName: "Cash $& Carry" }).includes("<title>Page not found | Cash $&amp; Carry</title>"));
check("two clients do not get the same page", dressed !== dressPlainPage(page["privacy.html"], { ...facts, options: { ...facts.options, theme_key: "fresh_green" } }));
check("a site hidden from search hides these pages too", /name="robots" content="noindex/.test(dressPlainPage(page["terms.html"], { ...facts, options: { ...facts.options, seo: false } })) && !/name="robots"/.test(dressed));

// ---- the builder and the search worker decide the same look ----
const cut = (source, start) => { const from = source.indexOf(start); const to = source.indexOf("\n}\n", from); if (from < 0 || to < 0) throw new Error(`not found: ${start}`); return source.slice(from, to + 3); };
const themes = builder.match(/^const supportedThemeKeys = .*$/m)[0];
const tools = { getBusinessIndustryPreset, getPresetServiceDescription, defaultCopy, normalizeSiteOptions, resolveColourMode, reviewsConfigExtra, creatorLinksConfigExtra, pageCopyConfigExtra, designConfig, realAnswer, realLines };
const buildSiteConfig = new Function(...Object.keys(tools), `${stripTypeScriptTypes([themes, ...["clean(", "clipText(", "record(", "textList(", "serviceDescription(", "buildSiteConfig("].map((name) => cut(builder, `function ${name}`))].join("\n"))}\nreturn buildSiteConfig;`)(...Object.values(tools));
const checked = { status: "validated", deterministic_safety_merge: true, schema_version: "nxq-business-build-plan-v1" };
const plans = [{}, { ai_enrichment: checked, design_strategy: { theme_key: "Ocean_Blue " } }, { ai_enrichment: { ...checked, status: "failed" }, design_strategy: { theme_key: "ocean_blue" } }, { ai_enrichment: { ...checked, deterministic_safety_merge: false }, design_strategy: { theme_key: "ocean_blue" } },
  { ai_enrichment: checked, design_strategy: { theme_key: "made_up" } }, { ai_enrichment: checked, design_strategy: { theme_key: "ocean_blue" }, site_options: { theme_key: "bold_red" } }, ...SITE_THEME_KEYS.map((theme_key) => ({ ai_enrichment: checked, design_strategy: { theme_key } }))];
const drift = (look) => plans.filter((plan) => look(plan).options.theme_key !== buildSiteConfig({ business: { name: "Oak" }, services: ["Pruning"], ...plan }).design.themeKey);
check(`location pages get the same color theme as the main pages, for ${plans.length} different plans`, drift(lookFromPlan).length === 0, JSON.stringify(drift(lookFromPlan)));
check("control: a look that ignores the plan's own suggestion is noticed", drift((plan) => ({ options: { theme_key: plan.site_options?.theme_key || "midnight_blue" } })).length > 0);
check("only a plan that says business-v2 is multi-page", lookFromPlan({ website_template: "business-v2" }).multiPage && !lookFromPlan({}).multiPage && !lookFromPlan(null).multiPage);

// ---- the client's own legal words win ----
const old = (inner) => `<!doctype html><html lang="en"><head><style>body{background:#070b12}</style></head><body><main class="shell"><a href="/">← Home</a>${inner}</main></body></html>`;
const standardInner = /<main[^>]*>([\s\S]*)<\/main>/.exec(page["privacy.html"])[1];
check("no page yet, or the standard words in the old look: the new standard page", [null, "", old(standardInner)].every((x) => { const r = keepOwnWords(page["privacy.html"], x); return r.html === page["privacy.html"] && r.kept === false; }));
const own = keepOwnWords(page["privacy.html"], old('<h1>Privacy</h1><p class="note">Our lawyer wrote this for $& customers.</p>'));
check("words the client changed are kept, inside the new look", own.kept && own.html.includes("Our lawyer wrote this for $& customers.") && own.html.includes('class="plain-note"') && own.html.includes("/pages.css") && !own.html.includes("baseline privacy surface") && !own.html.includes("background:#070b12"));
check("doing it again changes nothing", keepOwnWords(page["privacy.html"], own.html).html === own.html && keepOwnWords(page["privacy.html"], dressPlainPage(own.html, facts)).html === own.html);
check("a page that cannot be read safely is left alone", [old("<script>x</script><p>hi</p>"), "<html><body>no main</body></html>", old("a</main><main>b"), old('<form action="/x"></form>')].every((x) => keepOwnWords(page["privacy.html"], x) === null));
const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const packed = plainPageBase64(b64(page["404.html"]), b64(old("<h1>Größe’s page</h1>")), facts);
check("special letters survive the trip to GitHub and back", packed.kept && Buffer.from(packed.base64, "base64").toString("utf8").includes("Größe’s page") && plainPageBase64(b64(page["404.html"]), b64("<p>x</p>"), facts) === null);
check("the builder writes the shared files first, keeps the client's words, and reports what it did with each page", /for \(const file of \[\.\.\.PLAIN_SHARED, \.\.\.PLAIN_PAGES\]\)/.test(builder) && /if \(!page\) continue;/.test(builder) && /legal_pages: legalPages/.test(builder) && /"own_words_kept"/.test(builder));

// ---- location pages ----
const location = { display_name: "North <shop>", address_line1: "12 Elm St", city: "Chico", state_region: "CA", postal_code: "95926", phone: '(555) 010-2000"', email: "north@example.com", service_area: "Chico & Paradise", seo_slug: "chico-north" };
const services = [{ service_name: "Tree <removal>", summary: "" }, { service_name: "Pruning", summary: "Careful & tidy." }];
const make = (extra = {}) => locationPage({ businessName: facts.businessName, location, services, look: facts, styled: true, siteUrl: "https://oak.example/some/path?x=1", ...extra });
const styled = make();
check("a location page wears the client's look and has a header, contact link and footer", ['data-theme="warm_earth"', 'data-opening="block"', "/design.css", "/pages.css", 'class="site-header"', 'href="/contact.html?place=chico-north"', "/privacy.html"].every((x) => styled.includes(x)));
check("on a one-page site the contact link goes to the contact part of the home page", make({ look: { ...facts, multiPage: false } }).includes('href="/?place=chico-north#contact"'));
check("nothing a client typed becomes markup or closes the structured data", [styled, make({ styled: false })].every((x) => !/<b>|<shop>|<removal>/.test(x) && (x.match(/<\/script>/g) || []).length === (x.includes("/pages.js") ? 2 : 1)));
check("the phone link holds only digits", styled.includes('href="tel:5550102000"'));
check("the structured data is still valid and has the location's facts", (() => { const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(styled)[1]); return data["@type"] === "LocalBusiness" && data.address.addressLocality === "Chico" && data.areaServed === "Chico & Paradise" && data.url === "https://oak.example/locations/chico-north/" && !("aggregateRating" in data); })());
check("the street address is never published: a location does not say whether customers may visit, and it can be someone's home", [styled, make({ styled: false })].every((x) => !/12 Elm|95926/.test(x)));
check("the page names its real address: /locations/<slug>/, complete when the live address is known", styled.includes('rel="canonical" href="https://oak.example/locations/chico-north/"') && canonicalUrl(location, "") === "/locations/chico-north/" && canonicalUrl(location, "http://oak.example") === "/locations/chico-north/" && canonicalUrl(location, "nonsense") === "/locations/chico-north/");
check("the title is the location's own, once", (styled.match(/<title>/g) || []).length === 1 && make({ location: { ...location, seo_title: "Tree care, north Chico" } }).includes("<title>Tree care, north Chico</title>"));
check("a location with almost nothing filled in still makes a full page", (() => { const x = make({ location: { seo_slug: "x" }, services: null }); return x.includes("Send a message") && !/undefined|null|NaN/.test(x) && !x.includes("place-facts"); })());
const plain = make({ styled: false });
check("a site that has not been rebuilt keeps a page with its own styling", plain.includes("<style>") && !/pages\.css|styles\.css/.test(plain));
check("the location worker holds no key to a website: it only writes down which locations get a page", !/api\.github\.com|GITHUB_APP/.test(worker) && worker.includes('from("client_location_pages").upsert'));
const seoWorker = read("supabase/functions/build-business-seo-artifacts/index.ts");
check("the search worker makes these pages only for a site that has the shared page styles", /"pages\.css"/.test(seoWorker) && /look:lookFromPlan\(ctx\.plan\),styled:Boolean\(styles\)/.test(seoWorker));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll plain page checks passed (offline).");
process.exit(failures ? 1 : 0);

// Offline (no browser) contract test for the PARKED multi-page template templates/business-v2 (2026-12-03, docs/MULTI_PAGE_TEMPLATE_PLAN.md).
// The behaviour is proven in a real browser by scripts/manual/business-v2-e2e.mjs (needs Playwright, so it is not part of CI). This keeps the rules that matter from being broken by accident:
// four real pages, a menu that reaches every page that is on, no dead links, only the contact page owns id="contact", the page list can never switch off Home or Contact, the builder does not read v2 yet,
// and the pieces copied from v1 (brand allowlists, lead form, analytics) cannot drift unnoticed.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const v1 = "templates/business-v1";
const v2 = "templates/business-v2";
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "");
const pages = { "index.html": "home", "services.html": "services", "about.html": "about", "contact.html": "contact" };
const html = Object.fromEntries(Object.keys(pages).map((f) => [f, read(`${v2}/${f}`)]));
const app = read(`${v2}/app.js`);
const css = read(`${v2}/styles.css`);
const config = read(`${v2}/site.config.js`);
const assistant = read(`${v2}/assistant.js`);

check("the four pages and the shared files exist", [...Object.keys(pages), "app.js", "styles.css", "a11y.css", "site.config.js", "lead-form.js", "analytics.js", "assistant.js", "_headers", "404.html", "privacy.html", "terms.html", "accessibility.html", "README.md"].every((f) => fs.existsSync(`${v2}/${f}`)));
const builderText = read("supabase/functions/build-business-website/index.ts");
check("the builder reads v2 only when adopted, and then only through the allowlist: parked = it names only business-v1; adopted = templateFor() picks v1 or v2 and any other folder throws", (!/business-v2/.test(builderText) && /templates\/business-v1\//.test(builderText)) || (/templateFor\(buildPlanRecord\)/.test(builderText) && /template !== TEMPLATES\.v1 && template !== TEMPLATES\.v2/.test(builderText) && /templates\/\$\{template\}\//.test(builderText) && /Unknown website template/.test(builderText)));
check("the README says v2 is parked and not used by the builder", /PARKED/.test(read(`${v2}/README.md`)) && /not used by the builder/i.test(read(`${v2}/README.md`)));

for (const [file, id] of Object.entries(pages)) {
  const text = html[file];
  check(`${file}: body says which page it is (data-page="${id}")`, new RegExp(`<body data-page="${id}">`).test(text));
  check(`${file}: exactly one main heading (h1)`, (text.match(/<h1[\s>]/g) || []).length === 1);
  const ids = [...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  check(`${file}: every id is used once`, new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i).join(","));
  check(`${file}: has the skip link, a main landmark and the footer legal links`, /class="sr-only" href="#main-content"/.test(text) && /<main id="main-content">/.test(text) && /\/privacy\.html/.test(text) && /\/terms\.html/.test(text) && /\/accessibility\.html/.test(text));
  const nav = [...text.matchAll(/<a href="(\.\/[a-z]+\.html)" data-page="([a-z]+)">/g)].map((m) => [m[2], m[1]]);
  check(`${file}: the menu lists all four pages with the right file names`, JSON.stringify(nav) === JSON.stringify([["home", "./index.html"], ["services", "./services.html"], ["about", "./about.html"], ["contact", "./contact.html"]]), JSON.stringify(nav));
  const localLinks = [...text.matchAll(/href="(\.\/[a-z-]+\.html)"/g)].map((m) => m[1]);
  const dead = localLinks.filter((l) => !fs.existsSync(`${v2}/${l.slice(2)}`));
  check(`${file}: no link to a page that does not exist (${new Set(localLinks).size} distinct)`, dead.length === 0, dead.join(","));
  const anchors = [...text.matchAll(/href="#([A-Za-z0-9_-]+)"/g)].map((m) => m[1]).filter((a) => a !== "");
  check(`${file}: every in-page link (#...) has a target on the same page`, anchors.every((a) => ids.includes(a)), anchors.filter((a) => !ids.includes(a)).join(","));
  check(`${file}: no inline script, no inline event handler, no remote script`, !/<script(?![^>]*\ssrc=)/.test(text) && !/\son[a-z]+=/.test(text) && !/src="https?:/.test(text));
}
check('only the contact page owns id="contact" (the lead form and the assistant link depend on that)', Object.entries(html).every(([file, text]) => (file === "contact.html") === /\sid="contact"/.test(text)));
check("the home page shows a short list of services (3) and the services page the full list (8)", /id="service-grid" data-limit="3"/.test(html["index.html"]) && /id="service-grid" data-limit="8"/.test(html["services.html"]));
check("the about section stays on the home page (that is where Starter's about text lives)", /id="about"/.test(html["index.html"]) && /id="about-more"/.test(html["index.html"]));

// ---- the page list ----
const fileMap = /const PAGE_FILES = Object\.freeze\(\{([^}]*)\}\)/.exec(app)?.[1] || "";
const mapped = Object.fromEntries([...fileMap.matchAll(/(\w+): '\.\/([a-z]+\.html)'/g)].map((m) => [m[1], m[2]]));
check("app.js fixes the file name of each page itself, and the four match the real files", JSON.stringify(mapped) === JSON.stringify(Object.fromEntries(Object.entries(pages).map(([f, id]) => [id, f]))), JSON.stringify(mapped));
check("a page link only ever gets its address from that fixed list, never from config text", /link\.setAttribute\('href', PAGE_FILES\[id\]\)/.test(app) && !/\.href\s*=\s*(?:entry|config|siteConfig)/.test(app));
check("Home and Contact can never be switched off by the config", /id === 'home' \|\| id === 'contact' \|\|/.test(app));
check("with no page list the default is the three Starter pages", /DEFAULT_ENABLED = Object\.freeze\(\['home', 'services', 'contact'\]\)/.test(app));
const pagesBlock = /pages: \[([\s\S]*?)\],/.exec(config)?.[1] || "";
const entries = [...pagesBlock.matchAll(/\{ id: "(\w+)", enabled: (true|false) \}/g)].map((m) => [m[1], m[2] === "true"]);
check("the shipped config is the Starter set: Home, Services, Contact on and About off (3 pages)", JSON.stringify(entries) === JSON.stringify([["home", true], ["services", true], ["about", false], ["contact", true]]), JSON.stringify(entries));
check("the config schema version is v2", /schemaVersion: "nxq-business-v2"/.test(config));
check("each page gets its own title and description (not one for the whole site)", /function pageSeo/.test(app) && /document\.title = pageText\.title/.test(app) && /description\.setAttribute\('content', pageText\.description\)/.test(app));
check("the page you are on is marked in the menu and pages that are off are hidden", /setAttribute\('aria-current', 'page'\)/.test(app) && /link\.hidden = !enabled\.has\(id\)/.test(app));

// ---- the menu on a phone ----
check("the menu is NOT hidden on a phone (v1 hid it; a multi-page site cannot)", !/(^|\n)\s*nav\s*\{\s*display:\s*none;?\s*\}/.test(css) && /#site-nav \{ order: 3; width: 100%/.test(css));
check("a switched-off button really disappears (the button style must not override the hidden attribute: a v1 bug)", /\.primary-button\[hidden\], \.secondary-button\[hidden\], \.header-cta\[hidden\] \{ display: none; \}/.test(css));
check("v1 (today's client sites) hides a switched-off button too: a business with no phone or email must not show a dead 'Call now' button", /\.primary-button\[hidden\], \.secondary-button\[hidden\], \.header-cta\[hidden\] \{ display: none; \}/.test(read(`${v1}/styles.css`)));
check("the menu link for the current page is styled", /nav a\[aria-current="page"\]/.test(css));

// ---- carried over from v1 without drift ----
const same = (f) => read(`${v1}/${f}`) === read(`${v2}/${f}`) && read(`${v2}/${f}`).length > 0;
check("lead-form.js, analytics.js, a11y.css, _headers, privacy, terms and accessibility are byte-for-byte the v1 files", ["lead-form.js", "analytics.js", "a11y.css", "_headers", "privacy.html", "terms.html", "accessibility.html"].every(same), ["lead-form.js", "analytics.js", "a11y.css", "_headers", "privacy.html", "terms.html", "accessibility.html"].filter((f) => !same(f)).join(","));
const constLine = (text, name) => new RegExp(`const ${name} = .*`).exec(text)?.[0];
check("the logo and background file-name allowlists are identical to v1", ["LOGO_SRC", "BACKGROUND_SRC", "GALLERY_SRC", "BACKGROUND_STYLES"].every((n) => constLine(read(`${v1}/app.js`), n) && constLine(read(`${v1}/app.js`), n) === constLine(app, n)));
check("no config text is turned into markup: the only innerHTML uses are clearing a list", [...app.matchAll(/innerHTML\s*=\s*([^;]*);/g)].every((m) => m[1].trim() === "''") && !/outerHTML|insertAdjacentHTML|eval\(|new Function/.test(app));
const extra = assistant.split("\n").filter((l) => !read(`${v1}/assistant.js`).split("\n").includes(l));
check("assistant.js differs from v1 only in the contact-link lines (the form lives on the Contact page)", extra.length <= 5 && extra.every((l) => /contactHref|contact\.html|multi-page/.test(l)), extra.join(" | ").slice(0, 200));
check("the assistant accepts only #contact or ./contact.html#contact as its contact link", /\^\(\?:\\\.\\\/contact\\\.html\)\?#\[A-Za-z0-9_-\]\+\$/.test(assistant));
check("size budgets: each page under 8 KB, app.js under 36 KB (raised from 30 KB on 2026-12-09 for the language switcher), styles under 33 KB (raised from 30 KB on 2026-12-21 for the six full color palettes)", Object.values(html).every((t) => t.length < 8000) && app.length < 36000 && css.length < 33000, `app ${app.length}, css ${css.length}`);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll business template v2 checks passed (offline).");
process.exit(failures ? 1 : 0);

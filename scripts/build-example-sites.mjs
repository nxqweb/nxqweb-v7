// Builds the fictional example sites into public/examples/<slug>/ from the REAL client-site template (templates/business-v1) and the demo configs.
//   node scripts/build-example-sites.mjs --write   writes the files (run after changing a demo config or the template)
//   node scripts/build-example-sites.mjs --check   exits 1 if the committed files differ from what the template would produce (used by scripts/test-example-sites.mjs)
// Each example gets: the template's index.html with a visible "example site" banner, a noindex tag, no lead-form, analytics or assistant scripts and footer links to the Terium legal pages;
// the template's styles, accessibility styles and renderer unchanged; and the demo config with the example's colour theme.
import fs from "node:fs";
import path from "node:path";
import { exampleSites } from "../src/lib/exampleSites.ts";

const templateDir = "templates/business-v1";
const templateDirV2 = "templates/business-v2"; // multi-page template; used by examples marked template: "v2" (every page of the site is copied and treated the same way)
const pagesV2 = ["index.html", "services.html", "about.html", "contact.html"];
const outDir = "public/examples";
const read = (p) => fs.readFileSync(p, "utf8");

const bannerCss = `/* Example-site banner (added by scripts/build-example-sites.mjs). Dark bar, light text: readable on every theme. */
.demo-banner { background: #111; color: #fff; padding: 0.6rem 1rem; text-align: center; font: 600 0.9rem/1.4 system-ui, sans-serif; }
.demo-banner a { color: #ffe08a; text-decoration: underline; margin: 0 0.4rem; }
.demo-banner a:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
`;

export function buildExampleFiles() {
  const files = new Map();
  for (const site of exampleSites) {
   const v2 = site.template === "v2";
   const tdir = v2 ? templateDirV2 : templateDir;
   const stylesheets = { "styles.css": read(`${tdir}/styles.css`), "a11y.css": read(`${tdir}/a11y.css`), "app.js": read(`${tdir}/app.js`), ...(v2 ? { "design.css": read(`${tdir}/design.css`) } : {}) };
   const dir = `${outDir}/${site.slug}`;
   for (const page of v2 ? pagesV2 : ["index.html"]) {
    let html = read(`${tdir}/${page}`);
    const must = (needle, label) => { if (!html.includes(needle)) throw new Error(`template changed: cannot find ${label}`); };
    must('<meta name="viewport" content="width=device-width, initial-scale=1.0" />', "the viewport tag");
    html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1.0" />', '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <meta name="robots" content="noindex, nofollow" />');
    must('<link rel="stylesheet" href="./a11y.css" />', "the accessibility stylesheet link");
    html = html.replace('<link rel="stylesheet" href="./a11y.css" />', '<link rel="stylesheet" href="./a11y.css" />\n    <link rel="stylesheet" href="./demo.css" />');
    must('<a class="sr-only" href="#main-content">Skip to content</a>', "the skip link");
    html = html.replace('<a class="sr-only" href="#main-content">Skip to content</a>', '<a class="sr-only" href="#main-content">Skip to content</a>\n    <aside class="demo-banner" aria-label="About this example"><strong>Example site.</strong> A fictional business, built with the Terium Web template.<a href="/examples">More examples</a><a href="/plans">Plans</a></aside>');
    must('<script type="module" src="./lead-form.js"></script>', "the lead form script");
    html = html.replace('    <script type="module" src="./lead-form.js"></script>\n', "").replace('    <script type="module" src="./analytics.js"></script>\n', "").replace('    <script type="module" src="./assistant.js"></script>\n', "");
    must('<a href="/privacy.html">Privacy</a>', "the footer privacy link");
    html = html.replace(/<a href="\/privacy\.html">Privacy<\/a>\s*<a href="\/terms\.html">Terms<\/a>\s*<a href="\/accessibility\.html">Accessibility<\/a>/, '<a href="/privacy">Terium Privacy</a>\n        <a href="/terms">Terium Terms</a>');
    files.set(`${dir}/${page}`, html);
   }
   const design = v2 ? `{ themeKey: ${JSON.stringify(site.theme)}, styleKey: ${JSON.stringify(site.styleKey ?? "modern")}, scrollEffects: ${JSON.stringify(site.scrollEffects ?? "off")} }` : `{ themeKey: ${JSON.stringify(site.theme)} }`;
    const config = `${read(`${tdir}/${site.config}`).trimEnd()}\nsiteConfig.seo = { ...siteConfig.seo, enabled: false }; // fictional businesses: no structured data\nsiteConfig.design = ${design};\n`;
    files.set(`${dir}/site.config.js`, config);
    files.set(`${dir}/demo.css`, bannerCss);
    for (const [name, content] of Object.entries(stylesheets)) files.set(`${dir}/${name}`, content);
  }
  return files;
}

export function checkExampleFiles() {
  const problems = [];
  const expected = buildExampleFiles();
  for (const [file, content] of expected) {
    if (!fs.existsSync(file)) problems.push(`missing ${file}`);
    else if (read(file) !== content) problems.push(`out of date ${file}`);
  }
  if (fs.existsSync(outDir)) {
    for (const dir of fs.readdirSync(outDir, { withFileTypes: true })) {
      if (dir.isDirectory() && dir.name !== "thumbs" && !exampleSites.some((s) => s.slug === dir.name)) problems.push(`stale folder ${outDir}/${dir.name}`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--write")) {
    for (const [file, content] of buildExampleFiles()) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); }
    console.log(`wrote ${exampleSites.length} example sites to ${outDir}/`);
  } else {
    const problems = checkExampleFiles();
    if (problems.length) { console.log(problems.join("\n")); process.exit(1); }
    console.log(`example sites are up to date (${exampleSites.length})`);
  }
}

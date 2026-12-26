// Real-browser check of the SAVED page text (audit finding F3, 2026-12-03). The REAL template is assembled into a temp folder, the page is built the way the builder would build it
// (existing options, then supabase/functions/_shared/static-seo.mjs), and served locally with the template's own security policy. Proves what a link-preview crawler and a visitor
// WITHOUT scripts see (the real title, description, share tags, headline, cards and structured data), that scripts then add NO second copy, that SEO-off pages stay hidden and
// tag-free, and that a page built before this change still behaves exactly as it did. Run: PW_FROM=<global node_modules>/ node scripts/manual/static-seo-e2e.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { applyStaticOptions } from "../../supabase/functions/_shared/site-options.mjs";
import { applyStaticSeo, staticSeoFacts } from "../../supabase/functions/_shared/static-seo.mjs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };

const templateDir = process.env.TEMPLATE_DIR || "templates/business-v1";
const rawTemplate = fs.readFileSync(`${templateDir}/index.html`, "utf8");
const csp = (fs.readFileSync(`${templateDir}/_headers`, "utf8").match(/Content-Security-Policy:\s*(.+)/) || [])[1] || "";
const config = (seoEnabled = true) => ({
  schemaVersion: "nxq-business-v1",
  business: { name: "Oak Ridge Tree Service", type: "Tree service", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California" },
  brand: { eyebrow: "Tree care in Chico", headline: "Tree work, done carefully.", subheadline: "Removal, pruning and stump grinding in Chico, California.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: [{ title: "Tree removal", description: "Removal of trees that need to come down, with the area left tidy once the work is finished and the debris is cleared away for good." }, { title: "Pruning", description: "Trimming and shaping trees." }, { title: "Stump grinding", description: "Stumps ground below the surface." }],
  trust: { heading: "How it works", points: ["Request an estimate", "We follow up", "Work is scheduled"] },
  about: { heading: "About Oak Ridge", body: "A local tree service in Chico, California." },
  design: { themeKey: "midnight_blue", colorMode: "dark" },
  seo: { enabled: seoEnabled, title: "Oak Ridge Tree Service | Chico", description: "Tree removal, pruning and stump grinding in Chico, California.", keywords: [] },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
});

// the page as the builder would save it
const builtPage = (seoEnabled) => { const withOptions = applyStaticOptions(rawTemplate, { seo: seoEnabled, color_mode: "dark" }); return applyStaticSeo(withOptions, staticSeoFacts(config(seoEnabled))); };

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-seo-"));
for (const file of ["app.js", "styles.css", "a11y.css", "lead-form.js", "analytics.js", "privacy.html", "terms.html", "accessibility.html"]) fs.copyFileSync(`${templateDir}/${file}`, `${root}/${file}`);
let currentPage = rawTemplate; let currentConfig = config();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  res.setHeader("Content-Security-Policy", csp);
  if (url === "/" || url === "/index.html") { res.setHeader("content-type", "text/html; charset=utf-8"); return res.end(currentPage); }
  if (url === "/site.config.js") { res.setHeader("content-type", "text/javascript"); return res.end(`export const siteConfig = ${JSON.stringify(currentConfig)};`); }
  const file = path.join(root, url);
  if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) { res.setHeader("content-type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html"); return res.end(fs.readFileSync(file)); }
  res.statusCode = 404; res.end("not found");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const PLACEHOLDERS = ["Terium-Business Site", "Your Business", "Clear services", "Simple next steps", "approved Terium Web intake", "Local business website managed by Terium Web"];

async function open({ js = true, page: html, cfg }) {
  currentPage = html; currentConfig = cfg;
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, javaScriptEnabled: js });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) problems.push(`console: ${m.text()}`); }); // the browser asks for a favicon this little server does not have
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  return { page, context, problems };
}
const head = (page) => page.evaluate(() => ({
  title: document.title, description: document.querySelector('meta[name="description"]')?.content || "",
  og: Object.fromEntries([...document.querySelectorAll('meta[property^="og:"]')].map((m) => [m.getAttribute("property"), m.content])),
  ogCount: document.querySelectorAll('meta[property^="og:"]').length, ldCount: document.querySelectorAll('script[type="application/ld+json"]').length,
  ld: (() => { try { return JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent || "null"); } catch { return "bad json"; } })(),
  robots: [...document.querySelectorAll('meta[name="robots"]')].map((m) => m.content),
  h1: document.querySelector("h1")?.textContent?.trim(), brand: document.getElementById("brand-name")?.textContent, footer: document.getElementById("footer-name")?.textContent,
  eyebrow: document.getElementById("hero-eyebrow")?.textContent, cards: [...document.querySelectorAll(".visual-card strong")].map((n) => n.textContent), text: document.body.innerText,
}));

// ---- 1. what a link-preview crawler sees: the raw saved page, no scripts at all ----
{
  const built = builtPage(true); currentPage = built.html;
  const raw = await (await fetch(base + "/")).text();
  const tag = (re) => (re.exec(raw) || [])[1];
  ok("a crawler that never runs scripts reads the REAL title from the raw page", tag(/<title>([^<]*)<\/title>/) === "Oak Ridge Tree Service | Chico");
  ok("... the real description", tag(/<meta name="description" content="([^"]*)"/) === "Tree removal, pruning and stump grinding in Chico, California.");
  ok("... the real share title, description and site name (what chat apps and social networks use for the preview card)", tag(/property="og:title" content="([^"]*)"/) === "Oak Ridge Tree Service | Chico" && /property="og:description" content="Tree removal/.test(raw) && tag(/property="og:site_name" content="([^"]*)"/) === "Oak Ridge Tree Service");
  ok("... and none of the template's placeholder words anywhere in it", PLACEHOLDERS.every((p) => !raw.includes(p)));
}
{
  const { page, context, problems } = await open({ js: false, page: builtPage(true).html, cfg: config() }); const h = await head(page);
  ok("a visitor with scripts OFF sees the real headline, name, eyebrow and the two service cards", h.h1 === "Tree work, done carefully." && h.brand === "Oak Ridge Tree Service" && h.footer === "Oak Ridge Tree Service" && h.eyebrow === "Tree care in Chico" && h.cards.join("|") === "Tree removal|Pruning");
  ok("... and the real structured data and share tags are in the page", h.ld?.["@type"] === "LocalBusiness" && h.ld.name === "Oak Ridge Tree Service" && h.og["og:title"] === "Oak Ridge Tree Service | Chico");
  ok("... and no placeholder text is visible", PLACEHOLDERS.every((p) => !h.text.includes(p)), h.text.slice(0, 200));
  ok("scripts-off page raises no errors", problems.length === 0, JSON.stringify(problems));
  await context.close();
}

// ---- 2. with scripts on: the same page, no duplicates, no errors, the security policy enforced ----
{
  const { page, context, problems } = await open({ js: true, page: builtPage(true).html, cfg: config() }); const h = await head(page);
  ok("with scripts on the title, headline and cards are the same real text", h.title === "Oak Ridge Tree Service | Chico" && h.h1 === "Tree work, done carefully." && h.cards.join("|") === "Tree removal|Pruning");
  ok("scripts add NO second copy: exactly one of each share tag and exactly one structured-data block", h.ogCount === 4 && ["og:type", "og:title", "og:description", "og:site_name"].every((k) => h.og[k]) && h.ldCount === 1, JSON.stringify({ ogCount: h.ogCount, ldCount: h.ldCount }));
  ok("the structured data is still the client's own facts only", h.ld.telephone === "(555) 010-2000" && h.ld.email === "hello@example.com" && h.ld.areaServed === "Chico, California");
  ok("no script errors and no blocked loads under the template's security policy", problems.length === 0, JSON.stringify(problems));
  await context.close();
}

// ---- 3. SEO switched off: hidden from search, and no share tags or structured data, before or after scripts ----
for (const js of [false, true]) {
  const { page, context } = await open({ js, page: builtPage(false).html, cfg: config(false) }); const h = await head(page);
  ok(`SEO off, scripts ${js ? "on" : "off"}: asks search engines not to list the page (always the same value; the saved page and the script may each say it), and has no share tags and no structured data`, h.robots.length >= 1 && h.robots.every((v) => v === "noindex, nofollow") && h.ogCount === 0 && h.ldCount === 0, JSON.stringify({ robots: h.robots, og: h.ogCount, ld: h.ldCount }));
  ok(`SEO off, scripts ${js ? "on" : "off"}: the page still has its real title and headline`, h.title === "Oak Ridge Tree Service | Chico" && h.h1 === "Tree work, done carefully.");
  await context.close();
}

// ---- 4. a site built BEFORE this change (unmodified page) behaves exactly as it always did ----
{
  const { page, context, problems } = await open({ js: true, page: applyStaticOptions(rawTemplate, { seo: true, color_mode: "dark" }), cfg: config() }); const h = await head(page);
  ok("an older, unmodified saved page still works: scripts fill in the real text, one set of share tags, one structured-data block", h.title === "Oak Ridge Tree Service | Chico" && h.h1 === "Tree work, done carefully." && h.ogCount >= 3 && h.ldCount === 1 && problems.length === 0, JSON.stringify({ og: h.ogCount, ld: h.ldCount, problems }));
  await context.close();
}

// ---- 5. a hostile business name cannot break the page or run anything ----
{
  const cfg = config(); cfg.business.name = '</title><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>'; cfg.brand.headline = "</h1><img src=x onerror=\"window.__pwned=1\">";
  const built = applyStaticSeo(applyStaticOptions(rawTemplate, { seo: true, color_mode: "dark" }), staticSeoFacts(cfg));
  const { page, context } = await open({ js: true, page: built.html, cfg });
  ok("a hostile business name and headline run nothing and break nothing (shown as plain text)", (await page.evaluate(() => window.__pwned)) === undefined && (await page.evaluate(() => document.querySelectorAll("img[src='x']").length)) === 0 && (await head(page)).brand.includes("<script>"));
  await context.close();
}

await browser.close(); server.close(); fs.rmSync(root, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll static SEO browser checks passed.");
process.exit(failures ? 1 : 0);

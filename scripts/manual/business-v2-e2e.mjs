// Real-browser check of the PARKED multi-page Business template (templates/business-v2), 2026-12-03 (docs/MULTI_PAGE_TEMPLATE_PLAN.md).
// It serves the REAL template from a temp copy with the template's own security policy (CSP from _headers) and drives it at laptop and phone width, for the Starter set (3 pages),
// a Growth set (About on) and a Services-off edge case. Nothing external is contacted. Run: node scripts/manual/business-v2-e2e.mjs   (PW_FROM=<node_modules folder> if Playwright is elsewhere)
// TEMPLATE_DIR=<folder> runs it against another copy. SHOT=dir saves screenshots.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
const require = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/");
const { chromium } = require("playwright");
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };

// ---- a tiny real PNG for the logo ----
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]); };
function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) { raw[y * (width * 4 + 1)] = 0; for (let x = 0; x < width; x += 1) { const [r, g, b, a] = pixel(x, y); const o = y * (width * 4 + 1) + 1 + x * 4; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a; } }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const logoPng = png(300, 100, (x, y) => (y > 30 && y < 70 && x > 40 && x < 260 ? [18, 28, 52, 255] : [0, 0, 0, 0]));

const templateDir = process.env.TEMPLATE_DIR || "templates/business-v2";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-v2-"));
for (const file of fs.readdirSync(templateDir)) if (fs.statSync(`${templateDir}/${file}`).isFile() && file !== "site.config.js") fs.copyFileSync(`${templateDir}/${file}`, `${root}/${file}`);
const csp = (fs.readFileSync(`${templateDir}/_headers`, "utf8").match(/Content-Security-Policy:\s*(.+)/) || [])[1] || "";
ok("the template's own security policy was found (it is enforced during this test)", csp.includes("script-src 'self'"));

let currentConfig;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  res.setHeader("Content-Security-Policy", csp);
  if (url === "/site.config.js") { res.setHeader("content-type", "text/javascript"); return res.end(`export const siteConfig = ${JSON.stringify(currentConfig)};`); }
  if (url === "/brand/logo.png") { res.setHeader("content-type", "image/png"); return res.end(logoPng); }
  const file = path.join(root, url === "/" ? "index.html" : url);
  if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".html") ? "text/html" : "application/octet-stream";
    res.setHeader("content-type", type); return res.end(fs.readFileSync(file));
  }
  res.statusCode = 404; res.end("not found");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const config = (pages, extra = {}) => ({
  schemaVersion: "nxq-business-v2",
  pages,
  business: { name: "Maple Roofing", type: "Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Springfield" },
  brand: { eyebrow: "Roofing in Springfield", headline: "Roofs that last.", subheadline: "Repairs and replacements in Springfield.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: ["Roof repair", "Roof replacement", "Gutters", "Inspections", "Storm damage"].map((title) => ({ title, description: `${title} for homes in Springfield.` })),
  trust: { heading: "How it works", points: ["Request an estimate", "We follow up", "Work is scheduled"] },
  about: { heading: "About Maple Roofing", body: "A local roofing company in Springfield." },
  design: { themeKey: "midnight_blue", colorMode: "dark" },
  seo: { enabled: true, title: "Maple Roofing | Springfield", description: "Roof repair and replacement in Springfield." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
  ...extra,
});
const starter = [{ id: "home", enabled: true }, { id: "services", enabled: true }, { id: "about", enabled: false }, { id: "contact", enabled: true }];
const growth = [{ id: "home", enabled: true }, { id: "services", enabled: true }, { id: "about", enabled: true }, { id: "contact", enabled: true }];
const noServices = [{ id: "home", enabled: true }, { id: "services", enabled: false }, { id: "about", enabled: false }, { id: "contact", enabled: false }]; // Contact "off" must still stay on

const browser = await chromium.launch();
async function open(url, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  const response = await page.goto(`${base}${url}`, { waitUntil: "networkidle" });
  return { page, context, problems, status: response.status() };
}
const visibleNav = (page) => page.$$eval("#site-nav a", (links) => links.filter((a) => !a.hidden && getComputedStyle(a).display !== "none").map((a) => a.textContent.trim()));
const shot = async (page, name) => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOT, `${name}.png`), fullPage: true }); } };

// ================= Starter: 3 pages =================
currentConfig = config(starter);
for (const [file, id, title] of [["/index.html", "home", "Maple Roofing | Springfield"], ["/services.html", "services", "Services | Maple Roofing"], ["/contact.html", "contact", "Contact | Maple Roofing"]]) {
  const { page, context, problems, status } = await open(file);
  ok(`Starter ${id}: the page loads (HTTP ${status}) with no script or console error`, status === 200 && problems.length === 0, problems.join(" | "));
  ok(`Starter ${id}: the menu shows exactly Home, Services, Contact (About is off)`, JSON.stringify(await visibleNav(page)) === JSON.stringify(["Home", "Services", "Contact"]), JSON.stringify(await visibleNav(page)));
  ok(`Starter ${id}: the page you are on is marked in the menu`, (await page.$$eval('#site-nav a[aria-current="page"]', (a) => a.map((x) => x.dataset.page))).join() === id);
  ok(`Starter ${id}: its own title ("${title}") and a description`, (await page.title()) === title && (await page.getAttribute('meta[name="description"]', "content")).length > 10, await page.title());
  ok(`Starter ${id}: the business name shows in the header and footer`, (await page.textContent("#brand-name")) === "Maple Roofing" && (await page.textContent("#footer-name")) === "Maple Roofing");
  await shot(page, `starter-${id}`);
  await context.close();
}
{
  const { page, context } = await open("/index.html");
  ok("Starter home: a short list of 3 services, with a link to all of them", (await page.$$eval("#service-grid .service-card", (c) => c.length)) === 3 && await page.isVisible('.section-more a[href="./services.html"]'));
  ok("Starter home: the about text is on the home page and there is no 'more about us' link (no About page)", (await page.textContent("#about-body")).includes("local roofing") && !(await page.isVisible("#about-more")));
  ok("Starter home: the buttons lead to the Contact and Services pages", (await page.getAttribute("#primary-cta", "href")) === "./contact.html" && (await page.getAttribute("#secondary-cta", "href")) === "./services.html" && (await page.getAttribute("#header-cta", "href")) === "./contact.html");
  ok("Starter home: the hero cards show the business's own services", (await page.textContent("#hero-card-main strong")) === "Roof repair");
  // the real click path: click Services in the menu, then Contact
  await page.click('#site-nav a[data-page="services"]');
  await page.waitForLoadState("networkidle");
  ok("clicking Services in the menu opens the Services page", page.url().endsWith("/services.html") && (await page.textContent("h1")).includes("What we help"));
  ok("the Services page lists all 5 services (no cut to 3)", (await page.$$eval("#service-grid .service-card", (c) => c.length)) === 5);
  await page.click('#site-nav a[data-page="contact"]');
  await page.waitForLoadState("networkidle");
  ok("clicking Contact opens the Contact page with a working phone and email link", page.url().endsWith("/contact.html") && (await page.getAttribute("#phone-link", "href")) === "tel:5550102000" && (await page.getAttribute("#email-link", "href")) === "mailto:hello@example.com");
  ok("the Contact page says where the business serves", (await page.textContent("#contact-area")) === "Serving Springfield.");
  await page.click('#site-nav a[data-page="home"]');
  await page.waitForLoadState("networkidle");
  ok("clicking Home from the menu goes back to the home page", page.url().endsWith("/index.html"));
  await context.close();
}
// no dead links: every visible link on every Starter page opens (HTTP 200)
{
  const seen = new Set();
  for (const file of ["/index.html", "/services.html", "/contact.html"]) {
    const { page, context } = await open(file);
    const hrefs = await page.$$eval("a[href]", (links) => links.filter((a) => !a.hidden && getComputedStyle(a).display !== "none").map((a) => a.getAttribute("href")).filter((h) => h.startsWith("./") || h.startsWith("/")));
    hrefs.forEach((h) => seen.add(h));
    await context.close();
  }
  const bad = [];
  for (const href of seen) { const r = await fetch(new URL(href, `${base}/`)); if (r.status !== 200) bad.push(`${href} ${r.status}`); }
  ok(`Starter: every visible link on every page opens (${seen.size} distinct)`, bad.length === 0, bad.join(", "));
}

// ================= Phone width =================
for (const file of ["/index.html", "/services.html", "/contact.html"]) {
  const { page, context } = await open(file, { width: 390, height: 800 });
  ok(`phone ${file}: the menu is still there (3 links visible)`, (await visibleNav(page)).length === 3, JSON.stringify(await visibleNav(page)));
  ok(`phone ${file}: nothing sticks out sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), String(await page.evaluate(() => document.documentElement.scrollWidth)));
  await shot(page, `phone-${file.slice(1, -5)}`);
  await context.close();
}

// ================= Growth: 4 pages =================
currentConfig = config(growth);
{
  const { page, context, problems } = await open("/index.html");
  ok("Growth: the menu shows Home, Services, About, Contact", JSON.stringify(await visibleNav(page)) === JSON.stringify(["Home", "Services", "About", "Contact"]), JSON.stringify(await visibleNav(page)));
  ok("Growth home: a 'More about us' link appears", await page.isVisible('#about-more a[href="./about.html"]'));
  await page.click('#site-nav a[data-page="about"]');
  await page.waitForLoadState("networkidle");
  ok("Growth: the About page opens with its own title and the about text", page.url().endsWith("/about.html") && (await page.title()) === "About | Maple Roofing" && (await page.textContent("#about-body")).includes("local roofing") && problems.length === 0, await page.title());
  await context.close();
}
// per-page title/description from the config win over the made-up ones
currentConfig = config(growth.map((p) => (p.id === "services" ? { ...p, title: "Roof Repair and Replacement | Maple Roofing", description: "All our roofing services in Springfield." } : p)));
{
  const { page, context } = await open("/services.html");
  ok("a page entry in the config can set that page's own title and description", (await page.title()) === "Roof Repair and Replacement | Maple Roofing" && (await page.getAttribute('meta[name="description"]', "content")) === "All our roofing services in Springfield.");
  await context.close();
}

// ================= Edge: Services off, Contact "off" must stay on =================
currentConfig = config(noServices);
{
  const { page, context } = await open("/index.html");
  ok("Services off and Contact 'off': the menu still shows Home and Contact (Contact can never go away)", JSON.stringify(await visibleNav(page)) === JSON.stringify(["Home", "Contact"]), JSON.stringify(await visibleNav(page)));
  ok("Services off: the 'View services' button and the 'See all services' link are hidden", !(await page.isVisible("#secondary-cta")) && !(await page.isVisible('.section-more a[href="./services.html"]')));
  await context.close();
}
// config text can never point a menu link somewhere else
currentConfig = config([{ id: "home", enabled: true }, { id: "services", enabled: true, file: "https://evil.example/", href: "https://evil.example/" }, { id: "contact", enabled: true }, { id: "../etc", enabled: true }]);
{
  const { page, context } = await open("/index.html");
  const hrefs = await page.$$eval("#site-nav a", (links) => links.map((a) => a.getAttribute("href")));
  ok("a config that tries to name a file or an unknown page changes no link", hrefs.join() === "./index.html,./services.html,./about.html,./contact.html", hrefs.join());
  await context.close();
}

// A business with no phone and no email: the two contact buttons must really disappear (v1 shows two dead buttons)
currentConfig = config(starter, { business: { name: "Maple Roofing", type: "Roofing", phone: "", email: "", serviceArea: "" } });
{
  const { page, context } = await open("/contact.html");
  ok("no phone and no email: neither the 'Call now' nor the 'Send an email' button is shown", !(await page.isVisible("#phone-link")) && !(await page.isVisible("#email-link")));
  await context.close();
}

// ================= Logo on an inner page (no hero there) =================
currentConfig = config(starter, { brand: { ...config(starter).brand, logo: { src: "./brand/logo.png", showName: false } } });
{
  const { page, context, problems } = await open("/services.html");
  await page.waitForSelector("#brand-logo-plate:not([hidden])", { timeout: 5000 }).catch(() => {});
  ok("the logo shows in the header of an inner page (v1's code needed the hero, which inner pages do not have)", await page.isVisible("#brand-logo-plate") && !(await page.isVisible("#brand-mark")) && problems.length === 0, problems.join(" | "));
  ok("showName off: the name is kept for screen readers but not drawn next to the logo", (await page.getAttribute("#brand-name", "class")).includes("sr-only"));
  await shot(page, "logo-services");
  await context.close();
}

// ================= The lead form lands only on the Contact page =================
currentConfig = config(starter, { leads: { enabled: true, endpoint: "https://leads.example.test/ingest", formKey: "test-key" } });
for (const [file, expected] of [["/index.html", 0], ["/services.html", 0], ["/contact.html", 1]]) {
  const { page, context } = await open(file);
  ok(`lead form on ${file}: ${expected} form(s)`, (await page.$$eval("#nxq-lead-form", (f) => f.length)) === expected);
  await context.close();
}

await browser.close();
server.close();
fs.rmSync(root, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll business template v2 browser checks passed.");
process.exit(failures ? 1 : 0);

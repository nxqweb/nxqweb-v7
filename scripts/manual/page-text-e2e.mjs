// Real-browser check of the words written into a client's saved pages (2026-12-25): what a visitor or crawler WITHOUT scripts reads must be what the page shows once its script has run.
// Every page of both templates is opened twice, scripts off and scripts on, with the template's own security policy. Nothing external is contacted.
// Run: node scripts/manual/page-text-e2e.mjs   (SHOT=dir saves a before and after picture of the services page without scripts)
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { applyPageText } from "../../supabase/functions/_shared/page-text.mjs";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");

let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : ` - ${detail}`}`); if (!pass) failures += 1; };
const config = {
  business: { name: "Maple & Oak", type: "Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California" },
  brand: { eyebrow: "Roofing in Chico", headline: "Roofs that last.", subheadline: "Repairs and replacements.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: ["Roof repair", "Roof replacement", "Gutters", "Inspections", "Storm damage"].map((title) => ({ title, description: `${title} for homes in Chico, with "plain" prices & no <surprises>.` })),
  trust: { heading: "How it works", points: ["Request an estimate", "We follow up", "Work is scheduled"] }, about: { heading: "About Maple & Oak", body: "A local roofing company in Chico." },
  design: { themeKey: "midnight_blue", colorMode: "dark" }, seo: { enabled: true, title: "Maple & Oak | Chico", description: "Roof repair in Chico." },
  reviews: { title: "Kind words", items: [{ quote: "Great & quick.", name: "Sam", detail: "Chico" }] }, creatorLinks: { title: "Find us", items: [{ label: "Our shop", url: "https://shop.example.com/", kind: "Link" }] },
  leads: { enabled: false }, analytics: { enabled: false }, pages: ["home", "services", "about", "contact"].map((id) => ({ id, enabled: true })),
};
const ids = ["contact-business-name", "brand-mark", "about-mark", "business-type", "service-area", "contact-area", "primary-cta", "header-cta", "secondary-cta", "about-heading", "about-body", "trust-points", "service-grid", "phone-link", "email-link", "reviews-heading", "reviews-grid", "creator-links-heading", "creator-links-grid"];
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript" };
let template; let active; let saved = true;
const server = http.createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname.slice(1) || "index.html";
  const file = path.join("templates", template, path.normalize(`/${name}`));
  res.setHeader("Content-Security-Policy", /Content-Security-Policy:\s*(.+)/.exec(fs.readFileSync(`templates/${template}/_headers`, "utf8"))[1]);
  if (name !== "site.config.js" && !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
  res.setHeader("content-type", types[path.extname(name)] || "application/octet-stream");
  if (name === "site.config.js") res.end(`export const siteConfig = ${JSON.stringify(active)};`);
  else if (name.endsWith(".html") && saved) res.end(applyPageText(fs.readFileSync(file, "utf8"), active).html);
  else res.end(fs.readFileSync(file));
});
await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const read = async (file, javaScriptEnabled, shot) => {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`page error on ${file}: ${error.message}`));
  await page.goto(`${base}/${file}`);
  if (shot && process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, shot), fullPage: true });
  const found = {};
  for (const id of ids) {
    const element = page.locator(`#${id}`);
    if (await element.count()) found[id] = { text: (await element.textContent()).replace(/\s+/g, " ").trim(), html: (await element.innerHTML()).replace(/ class="(reveal|is-visible)[^"]*"/g, ""), href: await element.getAttribute("href"), seen: await element.isVisible() };
  }
  await context.close();
  return found;
};
const noContact = { ...config, business: { name: "Oak", type: "Roofing", phone: "", email: "", serviceArea: "" }, reviews: undefined, creatorLinks: undefined };
for (const [label, current] of [["full details", config], ["no phone, area, reviews or links", noContact]]) {
  active = current;
  for (const [name, files] of [["business-v1", ["index.html"]], ["business-v2", ["index.html", "services.html", "about.html", "contact.html"]]]) {
    template = name;
    for (const file of files) {
      const [plain, scripted] = [await read(file, false), await read(file, true)];
      const wrong = Object.keys(scripted).filter((id) => scripted[id].seen !== plain[id].seen || (scripted[id].seen && (scripted[id].text !== plain[id].text || scripted[id].href !== plain[id].href)));
      ok(`${name}/${file}, ${label}: the same words with and without scripts (${Object.keys(scripted).length} parts)`, wrong.length === 0, wrong.map((id) => `${id}: ${JSON.stringify([plain[id], scripted[id]])}`).join(" ").slice(0, 700));
    }
  }
}
active = config; template = "business-v2";
if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await read("services.html", false, "after.png"); }
saved = false;
const before = await read("services.html", false, "before.png");
ok("without this step the services list really was empty for a reader without scripts", before["service-grid"].text === "");
await browser.close(); server.close();
console.log(failures ? `\n${failures} failed.` : "\nAll page text checks passed.");
process.exit(failures ? 1 : 0);

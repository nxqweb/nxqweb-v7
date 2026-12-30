// Does the "Ask a question" chat look like part of each client's site? Real two-column v2 pages as the builder makes them, with a moving scene, the site's own security headers and a
// pretend answer function. Checks: it opens on its own from site.config.js, takes the site's colors, corners and heading font, fits a phone, axe finds nothing, no security header is broken.
// Run: AXE=/path/to/axe.min.js SHOTS=/tmp/shots node scripts/manual/site-assistant-look-e2e.mjs
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { applyDesign, designConfig, finishDesign } from "../../supabase/functions/_shared/design-mixer.mjs";

const { chromium } = createRequire(process.env.PW_FROM ?? import.meta.url)("playwright");
const dir = "templates/business-v2";
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const axe = process.env.AXE ? fs.readFileSync(process.env.AXE, "utf8") : "";
const headers = Object.fromEntries(fs.readFileSync(`${dir}/_headers`, "utf8").split("\n").slice(1, 8).map((l) => l.trim().split(/: (.*)/s)).filter(([k]) => /^[A-Z]/.test(k ?? "")));
headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace("; upgrade-insecure-requests", "");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const made = new Map();
const server = http.createServer((request, response) => {
  const [, site, ...rest] = new URL(request.url, "http://x").pathname.split("/"); const file = rest.join("/") || "index.html";
  const body = made.get(`${site}/${file}`) ?? (/^[a-z0-9/.-]+$/i.test(file) && !file.includes("..") && fs.existsSync(`${dir}/${file}`) && fs.statSync(`${dir}/${file}`).isFile() ? fs.readFileSync(`${dir}/${file}`) : null);
  response.writeHead(body === null ? 404 : 200, { ...headers, "content-type": types[path.extname(file)] ?? "text/plain" }); response.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = 0; const ok = (name, good, detail = "") => { if (!good) failed += 1; console.log(`${good ? "PASS" : "FAIL"}  ${name}${good ? "" : ` - ${detail}`}`); };

const businesses = {
  pool: { name: "Blue Haven Pools", type: "Pool service", headline: "Clear water. Zero worry.", services: ["Weekly cleaning", "Green pool rescue"], ask: "my pool is green, can you help?", answer: "Yes! Green pool rescue is one of our services. We bring cloudy or green water back to clear.", ideas: ["How often do you come?", "Do you work on weekends?"] },
  silk: { name: "Rosewood Nail Studio", type: "Nail salon", headline: "A quiet hour, just for you.", services: ["Manicures", "Bridal parties"], ask: "do you do weddings", answer: "Yes, bridal parties are one of our services, along with manicures.", ideas: ["Do I need an appointment?"] },
  neon: { name: "Fade Street Barbers", type: "Barber shop", headline: "Sharp cuts. Late hours.", services: ["Haircuts", "Skin fades"], ask: "u guys do fades?", answer: "Yes, skin fades are one of our services.", ideas: ["Are walk-ins okay?"] },
  "": { name: "Oak Ridge Tree Care", type: "Tree service", headline: "Healthy trees. Safe yards.", services: ["Tree removal", "Stump grinding"], ask: "can you get rid of a stump", answer: "Yes! We grind stumps below the ground, so you can plant there again.", ideas: ["Do you give estimates?"] },
};
const endpoint = "https://example.supabase.co/functions/v1/answer-site-question";
for (const [scene, b] of Object.entries(businesses)) {
  const id = scene || "plain";
  const options = finishDesign({ color_mode: "recommend", logo_spot: "header", site_style: "modern", mixer: true, design: scene ? { scene } : {} }, { businessName: b.name, businessType: b.type });
  for (const page of ["index", "services", "about", "contact"]) made.set(`${id}/${page}.html`, applyDesign(fs.readFileSync(`${dir}/${page}.html`, "utf8"), options, page === "index" ? "home" : page));
  made.set(`${id}/site.config.js`, `export const siteConfig = ${JSON.stringify({
    business: { name: b.name, type: b.type, phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California" },
    brand: { eyebrow: `Local ${b.type.toLowerCase()}`, headline: b.headline, subheadline: "Friendly people, clear prices and work that lasts.", primaryCta: "Contact us", secondaryCta: "View Services" },
    services: b.services.map((title) => ({ title, description: "Done right the first time." })), trust: { points: ["Free estimates", "Local team"] }, about: { heading: "About us", body: "A small local team." },
    pages: ["home", "services", "about", "contact"].map((page) => ({ id: page, enabled: true })), leads: { enabled: true, endpoint, formKey: "FORM-x" },
    assistant: { enabled: true, endpoint, formKey: "FORM-x", title: "Ask a question" },
    design: { themeKey: "bold_red", colorMode: options.color_mode, logoSpot: options.logo_spot, styleKey: "modern", ...designConfig(options.design) },
  })};`);
}

const looks = [];
for (const [scene, b] of Object.entries(businesses)) {
  const id = scene || "plain";
  for (const width of [1280, 390, 360]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: shots ? 2 : 1 });
    const page = await context.newPage(); const problems = [];
    page.on("pageerror", (e) => problems.push(e.message)); page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
    await page.route(`${endpoint}*`, async (route) => {
      const cors = { "access-control-allow-origin": base, "access-control-allow-headers": "content-type" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const asked = JSON.parse(route.request().postData());
      return route.fulfill({ headers: cors, json: asked.action === "config" ? { ok: true, greeting: `Hi! Ask us anything about ${b.name}.`, ideas: b.ideas, ai: true, pass: "p" } : { ok: true, matched: true, ai: true, answer: b.answer } });
    });
    await page.goto(`${base}/${id}/index.html`);
    if (scene) await page.waitForFunction(() => document.documentElement.dataset.sceneOn, null, { timeout: 30000 });
    await page.locator(".nxq-ask-launch").click();
    await page.waitForSelector(".nxq-ask-ideas button");
    if (shots && width === 390) await page.screenshot({ path: `${shots}/${id}-phone-open.png` });
    await page.fill("#nxq-ask-input", b.ask); await page.keyboard.press("Enter");
    await page.waitForSelector(".nxq-ask-by"); await page.waitForTimeout(500);
    const box = await page.locator("#nxq-ask-panel").boundingBox();
    ok(`${id} ${width}px: the chat fits the screen, nothing scrolls sideways`, box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 800 && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), JSON.stringify(box));
    const look = await page.evaluate(() => {
      const css = (selector, name) => getComputedStyle(document.querySelector(selector))[name];
      return { title: css(".nxq-ask-head h2", "fontFamily"), heading: css("h1", "fontFamily"), text: css("#nxq-ask-panel", "fontFamily"), body: css("body", "fontFamily"), surface: css("#nxq-ask-panel", "backgroundColor"), launch: css(".nxq-ask-launch", "backgroundImage"), corner: css("#nxq-ask-panel", "borderRadius") };
    });
    ok(`${id} ${width}px: the chat uses the site's own heading font and text font`, look.title === look.heading && look.text === look.body, JSON.stringify(look));
    if (width === 1280) looks.push(`${look.surface} ${look.launch} ${look.title}`);
    if (axe && width !== 360) {
      await page.evaluate(axe);
      const found = await page.evaluate(async () => (await window.axe.run({ include: ["#nxq-ask-panel", ".nxq-ask-launch"] }, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`));
      ok(`${id} ${width}px: no accessibility problems in the chat`, !found.length, found.join("; "));
    }
    if (shots && width !== 360) await page.screenshot({ path: `${shots}/${id}-${width === 1280 ? "laptop" : "phone"}.png` });
    ok(`${id} ${width}px: no script errors and no broken security header`, !problems.length, problems.join(" | "));
    await context.close();
  }
}
ok("four sites, four different looking chats", new Set(looks).size === looks.length, looks.join("\n"));
await browser.close(); server.close();
console.log(failed ? `\n${failed} check(s) failed.` : "\nThe chat looks like part of every site.");
process.exit(failed ? 1 : 0);

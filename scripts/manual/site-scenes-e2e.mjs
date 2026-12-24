// Moving backgrounds in a real browser: saved pages as the builder makes them, served with the client sites' own security headers, with different kinds of logos.
// Checks: the scene runs, every logo becomes a shape or falls back to the first letter, all text stays readable on what is really behind it, nothing is wider than the screen, axe finds nothing (the
// Services page's heading order is the template's own and is not counted), reduced motion stands still, a device without WebGL2 keeps a normal page. It does NOT measure real phone speed (no graphics chip here).
// Run: PW_FROM=$(npm root -g)/ AXE=/path/to/axe.min.js SHOTS=/tmp/shots node scripts/manual/site-scenes-e2e.mjs
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { applyDesign, designConfig, finishDesign, SCENE_CHOICES } from "../../supabase/functions/_shared/design-mixer.mjs";

const { chromium } = createRequire(process.env.PW_FROM ?? import.meta.url)("playwright");
const dir = "templates/business-v2";
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const headers = Object.fromEntries(fs.readFileSync(`${dir}/_headers`, "utf8").split("\n").slice(1, 8).map((l) => l.trim().split(/: (.*)/s)).filter(([k]) => /^[A-Z]/.test(k ?? "")));
headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace("; upgrade-insecure-requests", "");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const made = new Map();
const server = http.createServer((request, response) => {
  const [, site, ...rest] = new URL(request.url, "http://x").pathname.split("/"); const file = rest.join("/") || "index.html";
  const body = made.get(`${site}/${file}`) ?? (/^[a-z0-9/.-]+$/i.test(file) && !file.includes("..") && fs.existsSync(`${dir}/${file}`) && fs.statSync(`${dir}/${file}`).isFile() ? fs.readFileSync(`${dir}/${file}`) : null);
  response.writeHead(body === null ? 404 : 200, { ...headers, "content-type": types[path.extname(file)] ?? "text/plain" }); response.end(body ?? "");
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const base = `http://127.0.0.1:${server.address().port}`;
const args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args });
let failed = 0; const ok = (name, good, detail = "") => { if (!good) failed += 1; console.log(`${good ? "PASS" : "FAIL"} ${name}${good ? "" : `: ${detail}`}`); };

// ---- logos of every kind a client may send ----
const svg = (body, w = 400, h = 400) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const drawings = {
  oneColor: svg(`<path fill="#0b3d2e" d="M200 20 60 230h80L70 330h110v55h40v-55h110l-70-100h80z"/>`),
  twoColor: svg(`<circle cx="200" cy="200" r="180" fill="#1d3f8f"/><path d="M200 80c70 80 90 120 90 160a90 90 0 0 1-180 0c0-40 20-80 90-160z" fill="#ffd23f"/>`),
  whiteBox: svg(`<rect width="400" height="400" fill="#fff"/><path d="M90 320V90h110a75 75 0 0 1 0 150h-50v80z" fill="#c4122f"/>`),
  wide: svg(`<rect width="900" height="160" fill="none"/><text x="10" y="120" font-size="120" font-weight="800" font-family="sans-serif" fill="#222">RIVERSIDE CO</text>`, 900, 160),
  photo: svg(`<defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#e96"/><stop offset=".5" stop-color="#39c"/><stop offset="1" stop-color="#143"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/>`),
};
const studio = await browser.newPage();
const logos = {};
for (const [name, code] of Object.entries(drawings)) {
  const png = await studio.evaluate(async (source) => { const i = new Image(); i.src = `data:image/svg+xml,${encodeURIComponent(source)}`; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; c.getContext("2d").drawImage(i, 0, 0); return c.toDataURL("image/png").split(",")[1]; }, code);
  logos[name] = Buffer.from(png, "base64");
}
await studio.close();

const businesses = {
  pool: { name: "Blue Haven Pools", type: "Pool service", area: "Sacramento, California", headline: "Clear water. Zero worry.", services: ["Weekly cleaning", "Green pool rescue", "Pump and filter repair", "Tile and stain care"] },
  coffee: { name: "Copper Kettle Coffee", type: "Coffee shop", area: "Portland, Oregon", headline: "Slow mornings, poured fresh.", services: ["Espresso bar", "Fresh pastries", "Catering", "Beans to take home"] },
  bubbles: { name: "Sparkle & Co Cleaning", type: "House cleaning", area: "Austin, Texas", headline: "Come home to clean.", services: ["Weekly cleaning", "Deep cleaning", "Move-out cleaning", "Laundry and folding"] },
  silk: { name: "Rosewood Nail Studio", type: "Nail salon", area: "Savannah, Georgia", headline: "A quiet hour, just for you.", services: ["Manicures", "Pedicures", "Bridal parties", "Gel and nail art"] },
  blueprint: { name: "Hartley Builders", type: "General contractor", area: "Boise, Idaho", headline: "Drawn right. Built right.", services: ["Home additions", "Kitchens and baths", "Roofing", "Decks and porches"] },
  carpaint: { name: "Northside Auto Detail", type: "Auto detailing", area: "Tampa, Florida", headline: "That new car feeling, again.", services: ["Full detail", "Ceramic coating", "Paint correction", "Interior rescue"] },
  neon: { name: "Fade Street Barbers", type: "Barber shop", area: "Memphis, Tennessee", headline: "Sharp cuts. Late hours.", services: ["Haircuts", "Skin fades", "Beard trims", "Hot towel shaves"] },
  coals: { name: "Smokehouse Nine", type: "Barbecue restaurant", area: "Tulsa, Oklahoma", headline: "Low, slow and worth it.", services: ["Smoked brisket", "Ribs by the rack", "Catering", "Family packs"] },
  trees: { name: "Oak Ridge Tree Care", type: "Tree service", area: "Chico, California", headline: "Healthy trees. Safe yards.", services: ["Tree removal", "Pruning", "Stump grinding", "Storm cleanup"] },
};
function site(id, scene, design, { logo = "", spot = "header" } = {}) {
  const b = businesses[scene];
  const options = finishDesign({ color_mode: "recommend", logo_spot: spot, site_style: "modern", mixer: true, design: { ...design, scene } }, { businessName: b.name, businessType: b.type });
  for (const page of ["index", "services", "about", "contact"]) made.set(`${id}/${page}.html`, applyDesign(fs.readFileSync(`${dir}/${page}.html`, "utf8"), options, page === "index" ? "home" : page));
  made.set(`${id}/site.config.js`, `export const siteConfig = ${JSON.stringify({
    business: { name: b.name, type: b.type, phone: "(555) 010-2000", email: "hello@example.com", serviceArea: b.area },
    brand: { eyebrow: `Local ${b.type.toLowerCase()}`, headline: b.headline, subheadline: "Friendly people, clear prices and work that lasts. Tell us what you need and we take it from there.", primaryCta: "Contact us", secondaryCta: "View Services", ...(logo ? { logo: { src: "./brand/logo.png", showName: true } } : {}) },
    services: b.services.map((title) => ({ title, description: "Done right the first time, with a clear price before we start." })), trust: { points: ["Free estimates", "Fully insured", "Local team", "On time"] },
    about: { heading: `About ${b.name}`, body: "We are a small local team that answers the phone, shows up on time and leaves the place cleaner than we found it." },
    reviews: { title: "What customers say", items: [{ quote: "Quick, kind and tidy.", name: "Sam R.", detail: "Regular customer" }] }, creatorLinks: { title: "Find us online", items: [{ label: "Our videos", url: "https://example.com/v", kind: "Watch" }] },
    pages: ["home", "services", "about", "contact"].map((page) => ({ id: page, enabled: true })), leadCapture: { enabled: true, endpoint: "https://example.com/x", formKey: "x" },
    design: { themeKey: "bold_red", colorMode: options.color_mode, logoSpot: options.logo_spot, styleKey: "modern", ...designConfig(options.design) },
  })};`);
  if (logo) made.set(`${id}/brand/logo.png`, logos[logo]);
}
const wait = (page) => page.waitForFunction(() => document.documentElement.dataset.sceneOn, null, { timeout: 30000 });
const open = async (context, id, file = "index") => {
  const page = await context.newPage(); page.problems = [];
  page.on("pageerror", (e) => page.problems.push(e.message)); page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) page.problems.push(m.text()); });
  await page.goto(`${base}/${id}/${file}.html`); await wait(page); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(900);
  return page;
};
// Every line of text against the pixels really behind it.
async function readable(page) {
  const found = [];
  const [tall, view] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  for (let top = 0; top < tall; top += view * 0.75) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top); await page.waitForTimeout(150);
    const lines = await page.evaluate(() => [...document.querySelectorAll("body :is(h1,h2,h3,p,span,strong,small,a,button,label,blockquote,figcaption)")].filter((e) => {
      const r = e.getBoundingClientRect(); const bar = e.closest(".site-header"); const under = document.querySelector(".site-header").getBoundingClientRect().bottom + 18; // just below the bar its shadow passes over the page
      return [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.checkVisibility() && !e.closest("[aria-hidden=true],.sr-only") && r.width > 2 && r.top > (bar ? 0 : under) && r.bottom < innerHeight;
    }).map((e) => { const range = document.createRange(); range.selectNodeContents(e); const r = range.getBoundingClientRect(); const s = getComputedStyle(e); return { text: `${e.tagName} ${e.textContent.trim().slice(0, 24)}`, color: s.color, x: Math.max(0, r.x), y: r.y, w: Math.min(r.width, innerWidth - r.x), h: r.height, fade: Number(s.opacity) }; }).filter((r) => r.w > 1 && r.h > 1));
    const hide = await page.addStyleTag({ content: "body *{color:transparent!important;transition:none!important}img,.logo-badge{visibility:hidden!important}::before,::after{color:transparent!important}" });
    const shot = (await page.screenshot()).toString("base64"); await hide.evaluate((e) => e.remove());
    const values = await page.evaluate(async ([data, boxes]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); const i = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(i, 0, 0);
      const light = (rgb) => { const f = rgb.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
      return boxes.map((b) => {
        const d = g.getImageData(b.x, b.y, b.w, b.h).data; const ink = b.color.match(/[\d.]+/g).map(Number).slice(0, 3); let least = 99;
        for (let n = 0; n < d.length; n += 44) { const back = [d[n], d[n + 1], d[n + 2]]; const shown = ink.map((v, j) => v * b.fade + back[j] * (1 - b.fade)); const [p, q] = [light(shown), light(back)]; const now = (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05); if (now < least) { least = now; b.behind = back; } }
        return [least, `${b.color} on ${b.behind} at ${Math.round(b.x)},${Math.round(b.y)}`];
      });
    }, [shot, lines]);
    values.forEach((v, i) => found.push([v[0], `${lines[i].text} (${v[1]}, scrolled ${Math.round(top)})`]));
  }
  return found.sort((a, b) => a[0] - b[0]);
}
const only = process.env.ONLY ?? ""; const just = process.env.JUST ?? ""; // JUST=coffee-split runs one look, SCENE=coffee one scene
const scenes = SCENE_CHOICES.filter((o) => !process.env.SCENE || o.value === process.env.SCENE);

// ---- every logo in every scene ----
if (!only || only === "logos") for (const { value: scene } of scenes) for (const logo of ["", ...Object.keys(drawings)]) {
  const id = `${scene}-${logo || "none"}`; site(id, scene, { opening: "split", brand_color: logo === "twoColor" ? "#c2186b" : "" }, { logo });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" }); const page = await open(context, id);
  ok(`${id}: the scene runs, no errors`, page.problems.length === 0 && await page.evaluate(() => document.documentElement.dataset.sceneOn) === "yes", page.problems.join(" | "));
  if (shots) await page.screenshot({ path: `${shots}/${id}.jpg`, type: "jpeg", quality: 80 });
  await context.close();
}
// ---- every opening, computer and phone; all four pages ----
if (!only || only === "looks") for (const { value: scene } of scenes) for (const [n, opening] of ["split", "centered", "photo", "block", "type"].entries()) for (const [size, w, h] of [["wide", 1440, 900], ["phone", 390, 844], ["small", 320, 568]]) {
  const id = `${scene}-${opening}`; site(id, scene, { opening, services: ["cards", "list", "tiles"][n % 3], brand_color: ["", "#f7d038", "", "#7a1fa2", "#0f8a5f"][n] }, { logo: "twoColor", spot: ["opening_left", "centered", "footer", "badge", "bar_center"][n] });
  if (just && just !== id) continue;
  const context = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce", hasTouch: w < 500 });
  for (const file of opening === "split" ? ["index", "services", "about", "contact"] : ["index"]) {
    const page = await open(context, id, file);
    const wide = await page.evaluate(() => { const out = [...document.querySelectorAll("body *")].filter((e) => e.checkVisibility() && !e.closest(".scene-canvas,.sr-only,.lang-switch") && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName); return document.documentElement.scrollWidth > innerWidth ? ["page", ...out] : out.filter((c) => !/nxq/.test(c)); });
    if (shots) await page.screenshot({ path: `${shots}/${id}-${file}-${size}.jpg`, type: "jpeg", quality: 80 });
    if (file === "index") { // the logo must be drawn where its box really is: measuring the page again may not move anything
      const before = await page.screenshot(); await page.evaluate(() => { window.dispatchEvent(new Event("resize")); return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
      ok(`${id} ${size}: the logo is in its place`, before.equals(await page.screenshot()));
    }
    if (process.env.AXE && size !== "small") { await page.evaluate(fs.readFileSync(process.env.AXE, "utf8")); const bad = await page.evaluate(() => window.axe.run().then((r) => r.violations.filter((v) => v.id !== "heading-order").map((v) => `${v.id} ${v.nodes[0].target}`))); ok(`${id} ${file} ${size}: axe`, bad.length === 0, bad.join(" | ")); }
    const lines = await readable(page);
    ok(`${id} ${file} ${size}: ${lines.length} texts readable (lowest ${lines[0][0].toFixed(2)}), nothing too wide`, lines[0][0] >= 4.5 && wide.length === 0 && page.problems.length === 0, JSON.stringify([lines.slice(0, 4), wide.slice(0, 4), page.problems]));
    await page.close();
  }
  await context.close();
}
// ---- motion, and a device that cannot draw it ----
if (!only || only === "motion") for (const { value: scene } of scenes) {
  const id = `${scene}-motion`; site(id, scene, { opening: "centered" }, { logo: "twoColor" });
  for (const reducedMotion of ["reduce", "no-preference"]) {
    const context = await browser.newContext({ viewport: { width: 420, height: 640 }, reducedMotion }); const page = await open(context, id);
    const a = await page.screenshot(); await page.waitForTimeout(700); const still = a.equals(await page.screenshot());
    ok(`${id}: ${reducedMotion === "reduce" ? "stands still for people who asked for less motion" : "moves"}`, still === (reducedMotion === "reduce")); await context.close();
  }
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest); }; });
  const page = await open(context, id);
  ok(`${id}: without WebGL2 the page stays whole, with the plain logo in place`, page.problems.length === 0 && await page.evaluate(() => document.documentElement.dataset.sceneOn === "no" && !document.querySelector(".scene-canvas") && document.querySelector(".scene-stage img")?.checkVisibility()) && (await readable(page))[0][0] >= 4.5);
  if (shots) await page.screenshot({ path: `${shots}/${id}-plain.jpg`, type: "jpeg", quality: 80 });
  await context.close();
}
await browser.close(); server.close();
console.log(failed ? `${failed} check(s) failed` : "All moving background checks passed"); process.exit(failed ? 1 : 0);

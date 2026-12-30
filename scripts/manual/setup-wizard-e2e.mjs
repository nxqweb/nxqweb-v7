// Real-browser check of the 10-minute setup wizard and its live preview against a MOCKED Supabase (every network call is intercepted).
// Needs a BUILT app served with the real security headers, because the preview has to work under them:
//   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock-anon-key npx vite build --outDir /tmp/w/dist
//   DIST=/tmp/w/dist node scripts/manual/setup-wizard-e2e.mjs            (SHOT=dir saves screenshots)
// Part 1 compares the preview with the REAL website: the same answers, opened with the template's own script, must give the same words, looks and visible parts on every page.
// Part 2 walks through the wizard as a client: autosave to the account, resume on another device, one-tap answers, the logo, no way to change the plan, phone widths.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { NO_PREVIEW_BRAND, previewConfig, previewPages, renderPreviewPage } from "../../src/lib/sitePreview.ts";
import { pagesConfig } from "../../supabase/functions/_shared/multi-page.mjs";
import { applyDesign, DESIGN_FIELDS, designConfig, EMPTY_DESIGN, LOGO_SPOTS, SCENE_CHOICES } from "../../supabase/functions/_shared/design-mixer.mjs";

const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const dist = process.env.DIST || "dist";
const shot = process.env.SHOT;
const templateDir = "templates/business-v2";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };

// ---- one small server: the built app with netlify.toml's headers, the real template under /real/<case>/ and the preview documents under /preview/<case>/
const toml = fs.readFileSync("netlify.toml", "utf8");
const csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1].replace("; upgrade-insecure-requests", "");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const extra = new Map();
const server = http.createServer((request, response) => {
  const url = decodeURIComponent(request.url.split("?")[0]);
  if (extra.has(url)) { response.writeHead(200, { "content-type": types[path.extname(url)] }); response.end(extra.get(url)); return; }
  const real = /^\/real\/[a-z0-9_-]+\/((?:(?:fonts|scenes)\/)?[a-z0-9._-]+)$/.exec(url);
  if (real) { const file = path.join(templateDir, real[1]); response.writeHead(fs.existsSync(file) ? 200 : 404, { "content-type": types[path.extname(file)] || "text/plain" }); response.end(fs.existsSync(file) ? fs.readFileSync(file) : ""); return; }
  let file = path.join(dist, url);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, "index.html");
  response.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream", "content-security-policy": csp, "x-frame-options": "DENY", "cross-origin-opener-policy": "same-origin" });
  response.end(fs.readFileSync(file));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }); // the moving backgrounds need WebGL2

// ---- Part 1: the preview is the real website
const answers = {
  businessName: "Oak & Ridge <Tree> Service", tierKey: "growth", industry: "Tree service", services: "Tree removal, Pruning, Stump grinding, Storm cleanup", locations: "Chico, California", phone: "(555) 010-2000",
  email: "client@example.com", brandNotes: "Family run, local crews & honest quotes", styleDirection: "Clean, bold", reviewsText: "Fast and tidy - Sam, Chico\nGreat crew - Lee", creatorLinksText: "Our videos - https://youtube.com/@oak",
  colourMode: "dark", colourTheme: "recommend", background: "recommend", logoSpot: "header_panel", siteStyle: "modern", design: EMPTY_DESIGN,
};
const logoPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAXUlEQVR4nO3QMREAIBDAsBeBCDTh3wfIyECH7L3O2uf+bHSA1gAdoDVAB2gN0AFaA3SA1gAdoDVAB2gN0AFaA3SA1gAdoDVAB2gN0AFaA3SA1gAdoDVAB2gN0AHaA712qLVTVSfhAAAAAElFTkSuQmCC", "base64");
const cases = {
  "tree-growth": answers,
  "starter-light-elegant": { ...answers, tierKey: "starter", industry: "Dental office", services: "Cleanings", colourTheme: "fresh_green", background: "clean_white", colourMode: "recommend", siteStyle: "signature", reviewsText: "", creatorLinksText: "", phone: "", email: "" },
  "creator-gold": { ...answers, industry: "Podcast studio", services: "Weekly show\nLive events", colourTheme: "warm_earth", siteStyle: "signature", locations: "" },
  "red-default-mode": { ...answers, colourTheme: "bold_red", colourMode: "recommend" },
  "pastel-default-mode": { ...answers, colourTheme: "soft_pastel", colourMode: "recommend", siteStyle: "signature" },
  // The design mixer: every logo spot with a real logo, every value of every building block, an own color, a moved section and what gets mixed when nothing is picked.
  ...Object.fromEntries(LOGO_SPOTS.map((logoSpot, i) => [`logo-${logoSpot}`, { ...answers, logo: true, logoSpot, design: { ...EMPTY_DESIGN, logo_size: ["small", "medium", "large"][i % 3] } }])),
  ...Object.fromEntries(["split", "centered", "photo", "block", "type"].map((opening, i) => [`mix-${opening}`, { ...answers, logo: i % 2 === 0, colourMode: "recommend", logoSpot: i % 2 ? "mix" : "header_panel", siteStyle: i === 3 ? "signature" : "modern", design: { ...EMPTY_DESIGN, opening, services: DESIGN_FIELDS.services.options[i % 3].value, fonts: DESIGN_FIELDS.fonts.options[i].value, corners: DESIGN_FIELDS.corners.options[i % 3].value } }])),
  "own-color": { ...answers, logo: true, colourMode: "recommend", logoSpot: "mix", design: { ...EMPTY_DESIGN, fonts: "sharp", brand_color: "#7a1f3d", sections: ["reviews", "about", "links", "services", "trust"] } },
  ...Object.fromEntries(SCENE_CHOICES.map(({ value: scene }, i) => [`scene-${scene}`, { ...answers, logo: i % 3 !== 1, colourMode: i % 3 ? "recommend" : "dark", logoSpot: ["header_panel", "mix", "badge"][i % 3], siteStyle: i % 3 === 1 ? "signature" : "modern", design: { ...EMPTY_DESIGN, opening: ["split", "photo", "type"][i % 3], brand_color: ["", "#7a1f3d", "#f7d038"][i % 3], scene } }])),
  "mixed-elegant": { ...answers, businessName: "Luna Hair", industry: "Hair salon", logo: true, logoSpot: "mix", siteStyle: "signature" },
  empty: { ...answers, industry: "", services: "", locations: "", phone: "", email: "", brandNotes: "", styleDirection: "", reviewsText: "", creatorLinksText: "", tierKey: "starter" },
};
const template = { pages: Object.fromEntries(["home", "services", "about", "contact"].map((id) => [id, fs.readFileSync(`${templateDir}/${id === "home" ? "index" : id}.html`, "utf8")])), styles: fs.readFileSync(`${templateDir}/styles.css`, "utf8"), design: fs.readFileSync(`${templateDir}/design.css`, "utf8"), fonts: Object.fromEntries(fs.readdirSync(`${templateDir}/fonts`).map((file) => [file, `/real/fonts/fonts/${file}`])), a11y: fs.readFileSync(`${templateDir}/a11y.css`, "utf8"), scene: fs.readFileSync(`${templateDir}/scenes/scene.css`, "utf8") };
// What a visitor can see: every visible element's own words, plus the look set on the page itself.
const readPage = async () => {
  await document.fonts.ready;
  // The template's accessibility styles turn every style change into a (very short) transition, and inherited values pass it on level by level: wait until nothing moves.
  for (let quiet = 0; quiet < 3;) {
    const moving = document.getAnimations();
    moving.forEach((animation) => animation.finish());
    quiet = moving.length ? 0 : quiet + 1;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  const out = [`root ${["mode", "theme", "style", "bg", "opening", "services", "fonts", "corners", "logoSize", "bar", "ownColor", "scene"].map((key) => document.documentElement.dataset[key] ?? "-").join(" ")}`];
  for (const node of document.body.querySelectorAll("*")) {
    if (node.tagName === "SCRIPT" || !node.checkVisibility()) continue;
    const words = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent.trim()).filter(Boolean).join(" ");
    const box = node.getBoundingClientRect();
    if (node.tagName === "IMG") out.push(`logo ${node.id} [${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)}]`);
    if (words) out.push(`${node.tagName}.${node.className} [${Math.round(box.x)},${Math.round(box.width)}] ${words}${node.getAttribute("aria-current") ? " (current)" : ""}`);
  }
  return out;
};
const compare = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
for (const [name, value] of Object.entries(cases)) {
  const config = previewConfig(value);
  const pages = previewPages(value);
  extra.set(`/real/${name}/site.config.js`, `export const siteConfig = ${JSON.stringify({ ...config, ...(value.logo ? { brand: { ...config.brand, logo: { src: "./brand/logo.png", showName: true } } } : {}), design: { ...config.design, ...designConfig(config.design.mix) }, pages: pagesConfig(pages), seo: { enabled: true } })};`);
  extra.set(`/real/${name}/brand/logo.png`, logoPng);
  for (const id of pages) {
    const file = id === "home" ? "index" : id;
    // The real page as the builder saves it: with the mix already in it.
    extra.set(`/real/${name}/${file}.html`, applyDesign(template.pages[id], { logo_spot: config.design.logoSpot, design: config.design.mix }, id));
    const preview = renderPreviewPage(template, config, id, pages, value.logo ? { brand: { ...NO_PREVIEW_BRAND, logoUrl: `/real/${name}/brand/logo.png` } } : {});
    extra.set(`/preview/${name}/${file}.html`, preview.html);
    await compare.goto(`${base}/real/${name}/${file}.html`, { waitUntil: "load" });
    await compare.evaluate(() => document.querySelector("form")?.remove());
    if (value.logo) await compare.waitForFunction(() => [...document.querySelectorAll("#brand-logo, #footer-logo")].some((node) => node.complete && node.naturalWidth && node.checkVisibility()));
    const real = await compare.evaluate(readPage);
    await compare.goto(`${base}/preview/${name}/${file}.html`, { waitUntil: "load" });
    const mine = await compare.evaluate(readPage);
    const different = real.findIndex((line, index) => line !== mine[index]);
    ok(`preview equals the real website: ${name}, ${id} page (${real.length} visible parts)`, preview.missing.length === 0 && real.length > 10 && different === -1 && real.length === mine.length, `missing=[${preview.missing}] real="${real[different]}" preview="${mine[different]}"`);
  }
}
await compare.close();

// ---- Part 2: the wizard
const user = {
  id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {},
  user_metadata: { business_name: "Oak Ridge Tree Service", intake_industry: "Tree service", intake_phone: "(555) 010-2000", intake_service_area: "Chico, California", intake_family_answers: { services: "Tree removal, Pruning, Stump grinding" } },
};
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const client = { id: "c-oak", business_name: "Oak Ridge Tree Service", status: "lead", billing_status: "not_configured", billing_provider: null, monthly_price: 50, notes: "", auth_user_id: user.id };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
let serverDraft = { draft: {}, updated_at: null };
const saves = []; const sends = []; const problems = [];
const json = (route, body) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
async function open(width = 1280, height = 900, options = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  await context.addInitScript((value) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); }, session);
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); });
  await page.route("https://mock.supabase.co/**", async (route) => {
    const url = route.request().url();
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
    if (url.includes("/rpc/")) {
      const name = url.split("/rpc/")[1].split("?")[0];
      const body = JSON.parse(route.request().postData() || "{}");
      if (name === "get_my_setup_draft") return json(route, serverDraft);
      if (name === "save_my_setup_draft") { saves.push(body.p_draft); serverDraft = { draft: body.p_draft, updated_at: new Date().toISOString() }; return json(route, { ok: true, updated_at: serverDraft.updated_at }); }
      if (name === "submit_current_client_website_setup") { sends.push(body); return json(route, { ok: true }); }
      return json(route, /_page$/.test(name) ? [] : {});
    }
    if (url.includes("/auth/v1/user")) return json(route, user);
    if (url.includes("/rest/v1/")) {
      const table = url.split("/rest/v1/")[1].split("?")[0];
      const single = (route.request().headers().accept || "").includes("pgrst.object");
      const row = table === "clients" ? client : table === "projects" ? { id: "p1", client_id: client.id, website_status: "not_started" } : null;
      return json(route, row ? (single ? row : [row]) : single ? {} : []);
    }
    return json(route, {});
  });
  await page.goto(`${base}/client`, { waitUntil: "load" });
  return { page, context, frame: page.frameLocator('iframe[title="Live preview of your website"]') };
}
const settle = (page) => page.waitForTimeout(700);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// a started form waits behind "Continue my form", so the home page stays calm
const continueForm = async () => { const button = page.getByTestId("request-website-button"); await button.waitFor(); ok("a started form says it can be continued", (await button.textContent()) === "Continue my form"); await button.click(); };

let { page, context, frame } = await open();
await page.getByTestId("request-website-button").click();
await page.getByTestId("setup-wizard").waitFor();
ok("the wizard opens on step 1 of 5 and says about 10 minutes", /Step 1 of 5/.test(await page.getByTestId("setup-wizard").textContent()) && (await page.getByTestId("setup-minutes-left").textContent()) === "About 10 minutes left.");
ok("only one step is on screen", (await page.locator(".setup-wizard-panel:visible").count()) === 1);
await frame.locator("#hero-headline").waitFor();
await settle(page);
ok("the preview already shows the business from signup, under the real security headers", (await frame.locator("#brand-name").textContent()) === "Oak Ridge Tree Service" && /Oak Ridge Tree Service/.test(await frame.locator("#hero-headline").textContent()) && (await frame.locator(".service-card h3").allTextContents()).join() === "Tree removal,Pruning,Stump grinding");
await page.fill("#services", "Crane removal, Hedge care");
await page.fill("#brand-notes", "Three generations <b>of</b> tree people");
await settle(page);
ok("typing changes the preview, and typed code stays plain text", (await frame.locator(".service-card h3").allTextContents()).join() === "Crane removal,Hedge care" && (await frame.locator("#hero-subheadline").textContent()) === "Three generations <b>of</b> tree people");
if (shot) await page.getByTestId("setup-wizard").screenshot({ path: `${shot}/wizard-step1.png` });
await page.waitForTimeout(1800);
ok("the answers are saved to the account while typing, and the client is told", saves.at(-1)?.services === "Crane removal, Hedge care" && /Saved to your account at/.test(await page.getByTestId("setup-save-status").textContent()));
await page.getByTestId("setup-next").click();
ok("Next opens step 2 and moves the reader to its heading", (await page.locator("#business-phone").isVisible()) && (await page.evaluate(() => document.activeElement?.textContent)) === "Step 2 of 5: Contact and hours");
await page.getByTestId("setup-next").click();
await page.getByRole("button", { name: "Elegant", exact: true }).click();
await page.getByRole("button", { name: "Warm", exact: true }).click();
await page.getByRole("button", { name: "Warm", exact: true }).click();
ok("one-tap style words go in and out of the box", (await page.inputValue("#style-direction")) === "Elegant");
const root = (name) => frame.locator("html").getAttribute(name);
await page.getByLabel("Fresh green").check();
await page.getByTestId("site-style").getByLabel(/Elegant and centered/).check();
await page.getByRole("radio", { name: /^Light/ }).check();
await settle(page);
ok("tapping a look changes the preview: colors, style and light mode", (await root("data-theme")) === "fresh_green" && (await root("data-style")) === "signature" && (await root("data-mode")) === "light");
if (shot) await page.screenshot({ path: `${shot}/wizard-style.png` });
// the design mixer: the optional choices wait in fold-outs, which say how many are made
const folds = page.locator("details.design-fold");
ok("the style step keeps the optional choices folded", (await folds.count()) === 5 && (await folds.evaluateAll((list) => list.every((fold) => !fold.open))));
if (shot) { const wide = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 }); await folds.first().scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shot}/wizard-folds.png` }); await page.setViewportSize(wide); }
for (const fold of await folds.all()) await fold.locator("summary").click();
await page.getByTestId("design-opening").getByRole("radio", { name: /^Color block/ }).check();
await page.getByTestId("design-fonts").getByRole("radio", { name: /^Strong and tall/ }).check();
await page.getByTestId("design-corners").getByRole("radio", { name: /^Round/ }).check();
await page.getByTestId("logo-spot").getByRole("radio", { name: /^Bottom of every page/ }).check();
await page.getByTestId("design-sections").getByRole("button", { name: "Move Reviews up" }).click();
await page.getByTestId("design-brand-color").getByLabel("Color code").fill("#7a1f3d");
await settle(page);
ok("the mixer choices show in the preview right away, in the client's own color", (await root("data-opening")) === "block" && (await root("data-fonts")) === "strong" && (await root("data-corners")) === "round" && (await frame.locator(".primary-button").last().evaluate((node) => getComputedStyle(node.ownerDocument.documentElement).getPropertyValue("--button-start").trim())) === "#7a1f3d");
await page.getByTestId("design-sections").scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
ok("the preview stays in view while the client scrolls down to the last picker", await page.locator(".site-preview-stage").evaluate((node) => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.top < 200 && box.bottom > 300; }));
ok("the client's lettering is really loaded in the preview, from our own site", await frame.locator("html").evaluate((node) => [...node.ownerDocument.fonts].some((font) => /Site Oswald/.test(font.family) && font.status === "loaded")));
ok("a moved section is announced and moves in the list", /Reviews is now number 4 of 5/.test(await page.getByTestId("design-sections").textContent()) && (await page.getByTestId("design-sections").locator("li").nth(3).textContent()).startsWith("Reviews"));
await page.getByTestId("design-brand-color").getByLabel("Color code").fill("#7a");
ok("half a color code changes nothing and says what a code looks like", /looks like #1f7a4d/.test(await page.getByTestId("design-brand-color").textContent()));
await page.getByTestId("design-brand-color").getByLabel("Color code").fill("#7a1f3d");
// a moving background: drawn in the preview by the form itself, still there after more typing, gone again when it is switched off
const scenes = page.getByTestId("design-scene");
const alive = () => page.waitForFunction(() => { const doc = document.querySelector(".site-preview-stage iframe").contentDocument; return doc.documentElement.dataset.sceneOn === "yes" && doc.querySelectorAll(".scene-canvas").length === 1; }, null, { timeout: 30000 }).then(() => true, () => false);
ok("no moving background until someone picks one", await scenes.getByRole("radio", { name: /^No moving background/ }).isChecked() && (await root("data-scene")) === null && (await frame.locator(".scene-canvas").count()) === 0);
await page.evaluate(() => { window.drawn = 0; for (const own of [WebGL2RenderingContext.prototype]) { const real = own.drawArrays; own.drawArrays = function (...how) { window.drawn += 1; return real.apply(this, how); }; } });
await scenes.getByRole("radio", { name: /^Morning forest/ }).check();
ok("a moving background runs in the preview, under the portal's own security rules", await alive() && (await root("data-scene")) === "trees" && (await root("data-mode")) === "dark");
// Counted in drawn pictures, not in screenshots: without a graphics chip the scene stops by itself after a while, on purpose (engine.js), and two screenshots then look the same.
const moved = await page.waitForFunction(() => window.drawn > 20, null, { timeout: 15000 }).then(() => true, () => false);
ok("it really moves", moved);
if (shot) { await page.waitForTimeout(6000); await page.screenshot({ path: `${shot}/wizard-scene.png` }); }
await page.fill("#style-direction", "Elegant!"); await settle(page); await page.fill("#style-direction", "Elegant"); await settle(page);
ok("typing on keeps the picture, once", await alive());
await scenes.getByRole("radio", { name: /^No moving background/ }).check(); await settle(page);
ok("switching it off brings the client's own look back", (await root("data-scene")) === null && (await root("data-mode")) === "light" && (await frame.locator(".scene-canvas").count()) === 0);
await scenes.getByRole("radio", { name: /^Pool water/ }).check(); await alive();
if (shot) { await settle(page); await page.getByTestId("design-mixer").screenshot({ path: `${shot}/wizard-mixer.png` }); await page.screenshot({ path: `${shot}/wizard-mixed.png` }); }
for (let i = 0; i < 40 && saves.at(-1)?.design?.scene !== "pool"; i += 1) await page.waitForTimeout(500); // a drawn background is slow without a graphics card
await context.close();

// another device: nothing on it, everything in the account
({ page, context, frame } = await open(390, 844));
await continueForm();
await page.locator("#style-direction").waitFor({ state: "attached" });
await page.waitForFunction(() => document.querySelector("#style-direction")?.value === "Elegant");
ok("on another device the wizard comes back on the same step with every answer", (await page.locator("#style-direction").isVisible()) && (await page.inputValue("#services")) === "Crane removal, Hedge care");
for (const fold of await page.locator("details.design-fold").all()) await fold.locator("summary").click();
ok("the mixer choices came back too", await page.getByTestId("design-opening").getByRole("radio", { name: /^Color block/ }).isChecked() && (await page.getByTestId("design-brand-color").getByLabel("Color code").inputValue()) === "#7a1f3d" && (await page.getByTestId("design-sections").locator("li").nth(3).textContent()).startsWith("Reviews"));
ok("the moving background came back too", await page.getByTestId("design-scene").getByRole("radio", { name: /^Pool water/ }).isChecked());
ok("on a phone the preview waits behind a button", !(await page.getByTestId("site-preview").isVisible()));
await page.getByTestId("preview-toggle").click();
await frame.locator("#hero-headline").waitFor();
await settle(page);
ok("the phone preview shows the site at phone size", (await page.locator(".site-preview-stage iframe").evaluate((node) => node.contentWindow.innerWidth)) === 390 && (await root("data-theme")) === "fresh_green");
if (shot) await page.screenshot({ path: `${shot}/wizard-phone.png` });
await context.close();

for (const width of [390, 360]) {
  ({ page, context } = await open(width, 800));
  await continueForm();
  await page.getByTestId("setup-wizard").waitFor();
  const wide = [];
  for (const step of [1, 2, 3, 4, 5]) { await page.getByTestId(`setup-step-${step}`).click(); if ((await sideways(page)) > 0) wide.push(step); }
  ok(`no sideways scroll on any step at ${width}px`, wide.length === 0, `steps ${wide}`);
  await context.close();
}

// pages, logo, review, send
({ page, context, frame } = await open());
await continueForm();
await page.getByTestId("setup-step-4").click();
ok("the pages step says which pages the plan really builds", /Starter plan builds these pages: Home, Services and Contact\./.test(await page.getByTestId("plan-pages").textContent()) && (await page.locator('[data-testid^="preview-page-"]').count()) === 3);
await page.getByTestId("preview-page-contact").click();
await settle(page);
ok("the preview opens the other pages", (await frame.locator("#phone-link").textContent()) === "Call (555) 010-2000");
ok("nothing in the preview can be followed or run", (await frame.locator("a[href], script, form").count()) === 0 && (await page.locator(".site-preview-stage iframe").getAttribute("sandbox")) === "allow-same-origin");
await page.getByTestId("preview-page-home").click();
const picker = page.locator("#brand-file-logo");
if (await picker.count()) {
  await picker.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logoPng });
  await settle(page);
  ok("a logo shows in the preview as soon as it is picked, in the spot that was picked, before saving", (await frame.locator("#footer-logo").evaluate((node) => node.naturalWidth)) === 64 && (await frame.locator("#footer-logo-plate").getAttribute("data-tone")) === "light" && !(await frame.locator("#brand-logo").isVisible()));
} else ok("the logo box is on the pages step", false);
await page.getByTestId("setup-step-5").click();
ok("the last step lists what is missing", (await page.getByTestId("setup-missing").textContent())?.includes("The pages you want"));
await page.getByTestId("setup-missing").getByRole("button", { name: "The pages you want" }).click();
await page.waitForTimeout(200);
ok("tapping it goes straight to that answer", (await page.evaluate(() => document.activeElement?.id)) === "pages-needed");
for (const word of ["Home", "Services", "Contact"]) await page.getByTestId("setup-panel-4").getByRole("button", { name: word, exact: true }).click();
await page.getByTestId("setup-step-5").click();
ok("with everything answered the last step says so", await page.getByTestId("setup-all-answered").isVisible());
ok("before paying: the preview is there, sending is locked, and the I have paid button is right there", await page.getByTestId("site-preview").isVisible() && await page.getByRole("button", { name: /Request my website/ }).isDisabled() && await page.getByRole("button", { name: /I have paid/ }).isVisible());
ok("no plan or price can be picked anywhere in the wizard", (await page.locator(".package-card, input[name*=plan], input[name*=package], select[name*=plan]").count()) === 0 && /never changes your plan or price/.test(await page.getByTestId("setup-current-plan").textContent()));
if (shot) await page.getByTestId("setup-wizard").screenshot({ path: `${shot}/wizard-review.png` });
await page.waitForTimeout(2200); // let the last answers reach the account before this browser goes away
await context.close();

client.billing_status = "active";
({ page, context } = await open());
await continueForm();
await page.getByTestId("setup-step-5").click();
await page.locator(".agreement-box input[type=checkbox]").check();
await page.fill("#typed-signature", "Oak Owner");
await page.getByRole("button", { name: "Request my website" }).click();
await page.waitForTimeout(600);
const report = sends[0]?.target_setup_report || "";
ok("once the plan is active everything is sent in the same signed report as before", sends.length === 1 && sends[0].target_tier_key === "starter" && report.startsWith("NXQ WEB WEBSITE SETUP REPORT") && report.includes("\nWebsite colour theme: Fresh green\n") && report.includes("\nWebsite style: Elegant and centered\n") && report.includes("Pages / sections needed:\nHome, Services, Contact") && report.includes("\nStyle direction: Elegant\n"));
ok("the report carries the mixer choices, one line each", ["Design mixer: Mix what I skipped", "Page opening: Color block", "Font style: Strong and tall", "Corner shape: Round", "Section order: Your strengths, Services, About you, Reviews, Links", "Brand colour: #7a1f3d", "Logo spot: Bottom of every page"].every((line) => report.includes(`\n${line}\n`)) && !report.includes("Service layout:"), report.slice(0, 1200));
ok("the signature is never saved in the draft", saves.every((draft) => !("typedSignature" in draft) && !JSON.stringify(draft).includes("Oak Owner")));
await context.close();
client.billing_status = "not_configured";

// a booking client's site is not built from this template, so it must not be shown one
user.user_metadata.product_family_slug = "booking"; serverDraft = { draft: {}, updated_at: null };
({ page, context } = await open());
await page.getByTestId("request-website-button").click();
await page.getByTestId("setup-wizard").waitFor();
ok("a booking client gets the same steps without a preview of the wrong website", (await page.getByTestId("site-preview").count()) === 0 && (await page.getByTestId("preview-toggle").count()) === 0 && (await page.locator("#industry").isVisible()));
await context.close();

ok("no page errors and nothing blocked by the security policy", problems.length === 0, problems.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll setup wizard browser checks passed.");
process.exit(failures ? 1 : 0);

// Real-browser check of the client's LOGO and BACKGROUND on the Business template (templates/business-v1), 2026-12-02.
// It assembles the REAL template into a temp folder with generated test pictures (no real client files), serves it locally with the template's own security policy
// (CSP from _headers) and drives it at laptop, tablet and phone width. Run: PW_FROM=<global node_modules>/ node scripts/manual/business-brand-e2e.mjs
// TEMPLATE_DIR=<folder> runs it against another copy of the template (used by scripts/control-business-brand.mjs). SHOT=dir saves screenshots.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };

// ---- tiny PNG writer (no dependencies) so the test pictures are real, valid files ----
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]); };
function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) { raw[y * (width * 4 + 1)] = 0; for (let x = 0; x < width; x += 1) { const [r, g, b, a] = pixel(x, y); const o = y * (width * 4 + 1) + 1 + x * 4; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a; } }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const bars = (x, y) => (y > 70 && y < 130 && ((x > 60 && x < 200) || (x > 240 && x < 330) || (x > 370 && x < 540)));
const darkLogo = png(600, 200, (x, y) => (bars(x, y) ? [18, 28, 52, 255] : [0, 0, 0, 0]));        // dark shapes on see-through
const lightLogo = png(600, 200, (x, y) => (bars(x, y) ? [250, 250, 252, 255] : [0, 0, 0, 0]));      // white shapes on see-through
const solidLogo = png(400, 400, (x, y) => (Math.abs(x - 200) < 90 && Math.abs(y - 200) < 90 ? [180, 40, 40, 255] : [255, 255, 255, 255])); // its own white background
const brightBackground = png(1600, 900, () => [255, 255, 255, 255]);                                 // the worst case for light text
const darkBackground = png(1600, 900, () => [0, 0, 0, 255]);                                         // the worst case for dark text (light mode)
const nearBlackBackground = png(1600, 900, () => [10, 12, 20, 255]);                                // already dark: needs no extra dimming
const colorfulBackground = png(1600, 900, (x, y) => [Math.round((x / 1600) * 255), 120, Math.round((y / 900) * 255), 255]);

const templateDir = process.env.TEMPLATE_DIR || "templates/business-v1";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-brand-"));
for (const file of ["index.html", "app.js", "styles.css", "a11y.css", "lead-form.js", "analytics.js", "privacy.html", "terms.html", "accessibility.html"]) fs.copyFileSync(`${templateDir}/${file}`, `${root}/${file}`);
fs.mkdirSync(`${root}/brand`); fs.mkdirSync(`${root}/gallery`);
const csp = (fs.readFileSync(`${templateDir}/_headers`, "utf8").match(/Content-Security-Policy:\s*(.+)/) || [])[1] || "";
ok("the template's own security policy was found (it is enforced during this test)", csp.includes("img-src 'self'"));
let assets = {};
let currentConfig;
const requested = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  requested.push(url);
  res.setHeader("Content-Security-Policy", csp);
  if (url === "/site.config.js") { res.setHeader("content-type", "text/javascript"); return res.end(`export const siteConfig = ${JSON.stringify(currentConfig)};`); }
  if (url.startsWith("/brand/") && assets[url.slice(7)]) { res.setHeader("content-type", "image/png"); return res.end(assets[url.slice(7)]); }
  const file = path.join(root, url === "/" ? "index.html" : url);
  if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    const type = file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".html") ? "text/html" : "application/octet-stream";
    res.setHeader("content-type", type); return res.end(fs.readFileSync(file));
  }
  res.statusCode = 404; res.end("not found");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const baseConfig = () => ({
  schemaVersion: "nxq-business-v1",
  business: { name: "Oak Ridge Tree Service", type: "Tree service", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California" },
  brand: { eyebrow: "Tree care in Chico", headline: "Tree work, done carefully.", subheadline: "Removal, pruning and stump grinding in Chico, California.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: [
    { title: "Tree removal", description: "Removal of trees that need to come down, with the area left tidy once the work is finished and the debris is cleared away for good." },
    { title: "Pruning", description: "Trimming and shaping trees." },
    { title: "Stump grinding", description: "Stumps ground below the surface." },
  ],
  trust: { heading: "How it works", points: ["Request an estimate", "We follow up", "Work is scheduled"] },
  about: { heading: "About Oak Ridge", body: "A local tree service in Chico, California." },
  design: { themeKey: "midnight_blue", colorMode: "dark" },
  seo: { enabled: true, title: "Oak Ridge Tree Service | Chico", description: "Tree removal, pruning and stump grinding in Chico, California." },
  leads: { enabled: false, endpoint: "", formKey: "" },
  analytics: { enabled: false, endpoint: "", ingestKey: "", consentRequired: true, consentVersion: "v1", clicks: true, scrollDepth: true, mouseTracking: false },
});

const browser = await chromium.launch();
async function open(config, { width = 1440, height = 900, files = {} } = {}) {
  currentConfig = config; assets = files; requested.length = 0;
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) problems.push(`console: ${m.text()}`); });
  await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  return { page, context, problems };
}
const state = (page) => page.evaluate(() => {
  const vis = (id) => { const el = document.getElementById(id); if (!el) return false; const s = getComputedStyle(el); return !el.hidden && s.display !== "none" && el.getBoundingClientRect().width > 0; };
  const cs = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display : "none"; };
  const root = document.documentElement;
  return {
    mark: document.getElementById("brand-mark").textContent, markVisible: vis("brand-mark"), aboutMark: document.getElementById("about-mark").textContent,
    headerPlate: vis("brand-logo-plate"), heroPlate: vis("hero-logo-plate"), headerTone: document.getElementById("brand-logo-plate").dataset.tone || "", heroTone: document.getElementById("hero-logo-plate").dataset.tone || "",
    headerLogoSrc: document.getElementById("brand-logo").getAttribute("src") || "", headerLogoLoaded: document.getElementById("brand-logo").naturalWidth > 0,
    hasLogoClass: document.querySelector(".hero-visual").classList.contains("has-logo"), cardMainDisplay: cs("#hero-card-main"), cardAltDisplay: cs("#hero-card-alt"),
    cards: ["hero-card-main", "hero-card-alt"].map((id) => [...document.getElementById(id).querySelectorAll("span,strong,small")].map((n) => n.textContent)),
    brandNameHidden: document.getElementById("brand-name").classList.contains("sr-only"),
    bg: root.dataset.bg || "", bgLayer: vis("site-bg"), bgImageVar: root.style.getPropertyValue("--site-bg-image"), bgDim: root.style.getPropertyValue("--site-bg-dim"),
    bgImageCss: getComputedStyle(document.getElementById("site-bg")).backgroundImage,
    overflowX: root.scrollWidth > window.innerWidth, csp: window.__csp,
    rects: ["hero-card-main", "hero-card-alt"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width }; }),
  };
});
const shot = async (page, name) => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await page.screenshot({ path: path.join(process.env.SHOT, `${name}.png`), fullPage: false }); } };

// ---- 1. a site with no brand pictures behaves as before, with real content in the cards ----
{
  const { page, context, problems } = await open(baseConfig(), { files: {} });
  const s = await state(page);
  ok("no logo: the letter mark is the business's own first letter (not 'N' for Terium)", s.markVisible && s.mark === "O" && s.aboutMark === "O");
  ok("no logo: no logo plates are shown and the hero has no logo class", !s.headerPlate && !s.heroPlate && !s.hasLogoClass);
  ok("the hero cards show the business's own first two services, shortened, not filler", s.cards[0][1] === "Tree removal" && s.cards[0][2].endsWith("…") && s.cards[0][2].length <= 91 && s.cards[1][1] === "Pruning" && s.cards[1][2] === "Trimming and shaping trees." && !JSON.stringify(s.cards).includes("Clear services"));
  ok("no background chosen: no background layer, the default look is untouched", s.bg === "" && !s.bgLayer);
  ok("no problems: no script errors and no blocked loads under the real security policy", problems.length === 0 && s.csp.length === 0, JSON.stringify([problems, s.csp]));
  await context.close();
}
{
  const cfg = baseConfig(); cfg.services = [{ title: "Only service", description: "The only one." }];
  const { page, context } = await open(cfg); const s = await state(page);
  ok("with one service the second card is hidden (no leftover filler)", s.cards[0][1] === "Only service" && s.cardAltDisplay === "none");
  await context.close();
}

// ---- 2. logos ----
const withLogo = (extra = {}) => { const c = baseConfig(); c.brand.logo = { src: "./brand/logo.png", ...extra }; return c; };
for (const [label, file, headerTone] of [["a dark logo on see-through", darkLogo, "light"], ["a white logo on see-through", lightLogo, "dark"], ["a logo with its own solid white background", solidLogo, "light"]]) {
  const { page, context, problems } = await open(withLogo(), { files: { "logo.png": file } }); const s = await state(page);
  ok(`${label}: it is shown in the header AND the hero, the letter mark steps aside`, s.headerPlate && s.heroPlate && s.headerLogoLoaded && s.headerLogoSrc === "./brand/logo.png" && !s.markVisible && s.hasLogoClass);
  ok(`${label}: the plate is chosen to keep it readable (${headerTone})`, s.headerTone === headerTone && s.heroTone === headerTone, `${s.headerTone}/${s.heroTone}`);
  ok(`${label}: the filler cards give way to the logo`, s.cardMainDisplay === "none" && s.cardAltDisplay === "none");
  ok(`${label}: no script errors, no blocked loads`, problems.length === 0 && s.csp.length === 0, JSON.stringify([problems, s.csp]));
  if (label.startsWith("a dark")) await shot(page, "logo-dark-on-dark-theme");
  await context.close();
}
{
  const { page, context } = await open(withLogo({ showName: false }), { files: { "logo.png": darkLogo } }); const s = await state(page);
  const { page: p2, context: c2 } = await open(withLogo({ showName: true }), { files: { "logo.png": darkLogo } }); const s2 = await state(p2);
  ok("showName off keeps the name for screen readers but not drawn; on (or unset) draws it", s.brandNameHidden === true && s2.brandNameHidden === false);
  await context.close(); await c2.close();
}
{
  const light = withLogo(); light.design.colorMode = "light";
  const { page, context } = await open(light, { files: { "logo.png": darkLogo } }); const s = await state(page);
  ok("light mode: a dark logo still gets a light plate", s.headerTone === "light" && s.headerPlate);
  await shot(page, "logo-light-mode"); await context.close();
}
for (const src of ["https://evil.example/logo.png", "//evil.example/logo.png", "./brand/../secret.png", "./gallery/a.png", "./brand/logo.svg", "./brand/logo.png?x=1", "./brand/LOGO.png.exe", "javascript:alert(1)", "data:image/png;base64,AAAA", "/brand/logo.png", "./brand/logo.png\" onerror=\"alert(1)", 42, null, ""]) {
  const cfg = baseConfig(); cfg.brand.logo = { src };
  const { page, context } = await open(cfg, { files: { "logo.png": darkLogo } }); const s = await state(page);
  const leaked = requested.filter((u) => /evil|secret|logo\.svg|\.exe/.test(u) || (u.startsWith("/brand/") && src !== "./brand/logo.png"));
  if (!(!s.headerPlate && !s.heroPlate && s.markVisible && leaked.length === 0)) ok(`a hostile or wrong logo path is refused and never requested: ${JSON.stringify(src)}`, false, JSON.stringify({ s: [s.headerPlate, s.heroPlate, s.markVisible], leaked }));
  await context.close();
}
{
  const { page, context, problems } = await open(withLogo(), { files: {} }); const s = await state(page);
  ok("a valid path whose file is missing shows no broken picture: the letter mark and the normal hero stay", !s.headerPlate && !s.heroPlate && s.markVisible && !s.hasLogoClass && s.cardMainDisplay !== "none" && problems.length === 0, JSON.stringify(problems));
  await context.close();
}

// ---- 3. backgrounds ----
const withBackground = (background, mode = "dark") => { const c = baseConfig(); c.design.background = background; c.design.colorMode = mode; return c; };
{
  const { page, context, problems } = await open(withBackground({ type: "image", src: "./brand/background.png" }), { files: { "background.png": colorfulBackground } }); const s = await state(page);
  ok("an uploaded background is shown, dimmed (at least the default 0.6, more if the picture is bright), from the site's own folder only", s.bg === "image" && s.bgLayer && s.bgImageVar === 'url("./brand/background.png")' && Number(s.bgDim) >= 0.6 && Number(s.bgDim) <= 0.85 && s.bgImageCss.includes("/brand/background.png"), s.bgDim);
  ok("the background loads under the real security policy with no errors", problems.length === 0 && s.csp.length === 0, JSON.stringify([problems, s.csp]));
  await shot(page, "background-uploaded"); await context.close();
}
for (const [given, expected] of [[0.3, "0.3"], [5, "0.85"], [-1, "0"], ["abc", "0.6"], [null, "0.6"], [undefined, "0.6"], [0, "0"], [0.85, "0.85"]]) {
  const { page, context } = await open(withBackground({ type: "image", src: "./brand/background.png", dim: given }), { files: { "background.png": nearBlackBackground } }); const s = await state(page);
  if (s.bgDim !== expected) ok(`the dim amount ${JSON.stringify(given)} becomes ${expected}`, false, `got ${s.bgDim}`);
  await context.close();
}
for (const src of ["https://evil.example/b.png", "./brand/../x.png", "./gallery/a.png", "./brand/background.svg", "javascript:alert(1)", "./brand/background.png\"); background: url(\"https://evil.example/x", 7, null]) {
  const { page, context } = await open(withBackground({ type: "image", src }), { files: { "background.png": colorfulBackground } }); const s = await state(page);
  const leaked = requested.filter((u) => /evil|\.\.|background\.svg/.test(u));
  if (!(s.bg === "" && !s.bgLayer && leaked.length === 0)) ok(`a hostile or wrong background path is refused: ${JSON.stringify(src)}`, false, JSON.stringify({ bg: s.bg, leaked }));
  await context.close();
}
for (const style of ["aurora", "grid", "spotlight"]) {
  for (const mode of ["dark", "light"]) {
    const { page, context, problems } = await open(withBackground({ type: "style", style }, mode)); const s = await state(page);
    ok(`built-in style "${style}" (${mode} mode): drawn from the theme's colours, no picture file needed, no errors`,
      s.bg === style && s.bgLayer && s.bgImageCss !== "none" && problems.length === 0 && s.csp.length === 0 && requested.every((u) => !u.startsWith("/brand/")),
      JSON.stringify({ bg: s.bg, layer: s.bgLayer, css: s.bgImageCss.slice(0, 60), problems }));
    if (mode === "dark") await shot(page, `background-style-${style}`);
    await context.close();
  }
}
for (const background of [{ type: "style", style: "evil" }, { type: "style", style: "ambient" }, { type: "style" }, { type: "wat", src: "./brand/background.png" }, "aurora", 5, null]) {
  const { page, context } = await open(withBackground(background), { files: { "background.png": colorfulBackground } }); const s = await state(page);
  if (!(s.bg === "" && !s.bgLayer)) ok(`an unknown or default background setting changes nothing: ${JSON.stringify(background)}`, false, s.bg);
  await context.close();
}

// ---- 4. readability on the worst backgrounds (checked on real rendered pixels, against the page's SOFTEST text colour) ----
async function backgroundPixels(config, files) {
  const { page, context } = await open(config, { files });
  const pngBuffer = await page.screenshot({ clip: { x: 0, y: 160, width: 24, height: 60 } });
  const colors = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return { soft: s.getPropertyValue("--muted").trim(), page: s.getPropertyValue("--bg").trim(), dim: s.getPropertyValue("--site-bg-dim").trim() }; });
  const reader = await context.newPage();
  await reader.setContent(`<img id=i src="data:image/png;base64,${pngBuffer.toString("base64")}">`);
  const result = await reader.evaluate((c) => {
    const img = document.getElementById("i"); const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight; const x = cv.getContext("2d"); x.drawImage(img, 0, 0);
    const d = x.getImageData(2, 2, 1, 1).data; const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const a = lum([d[0], d[1], d[2]]); const b = lum(hex(c.soft));
    return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), pixel: [d[0], d[1], d[2]], plain: hex(c.page), dim: c.dim };
  }, colors);
  await context.close(); return result;
}
{
  const white = await backgroundPixels(withBackground({ type: "image", src: "./brand/background.png" }, "dark"), { "background.png": brightBackground });
  ok(`worst case: a pure white picture on the dark theme keeps the softest text readable (${white.ratio.toFixed(1)}:1, dim ${white.dim}, pixel ${white.pixel}; needs 4.5)`, white.ratio >= 4.5 && Number(white.dim) > 0.6, JSON.stringify(white));
  const black = await backgroundPixels(withBackground({ type: "image", src: "./brand/background.png" }, "light"), { "background.png": darkBackground });
  ok(`worst case: a pure black picture on the light theme keeps the softest text readable (${black.ratio.toFixed(1)}:1, dim ${black.dim}, pixel ${black.pixel}; needs 4.5)`, black.ratio >= 4.5 && Number(black.dim) > 0.6, JSON.stringify(black));
  const colorful = await backgroundPixels(withBackground({ type: "image", src: "./brand/background.png" }, "dark"), { "background.png": colorfulBackground });
  ok(`the picture is REALLY visible in the rendered page, not hidden behind the body (pixel ${colorful.pixel} vs plain ${colorful.plain})`, colorful.pixel.some((c, i) => Math.abs(c - colorful.plain[i]) > 12) && colorful.ratio >= 4.5, JSON.stringify(colorful));
  const dark = await backgroundPixels(withBackground({ type: "image", src: "./brand/background.png" }, "dark"), { "background.png": nearBlackBackground });
  ok(`an already-dark picture is not over-dimmed (dim ${dark.dim})`, Number(dark.dim) === 0.6, JSON.stringify(dark));
}
{
  const both = withBackground({ type: "image", src: "./brand/background.png" }, "both");
  const { page, context } = await open(both, { files: { "background.png": brightBackground } });
  const darkDim = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--site-bg-dim").trim());
  await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; document.dispatchEvent(new Event("nxq-mode-change")); });
  const darkDim2 = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--site-bg-dim").trim());
  await page.evaluate(() => { document.documentElement.dataset.mode = "light"; document.dispatchEvent(new Event("nxq-mode-change")); });
  const lightDim = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--site-bg-dim").trim());
  ok(`switching dark and light re-fits the dimming for a white picture (dark ${darkDim2}, light ${lightDim})`, Number(darkDim2) > Number(lightDim) && darkDim === darkDim2 || (Number(darkDim2) > 0.6 && Number(lightDim) === 0.6), JSON.stringify({ darkDim, darkDim2, lightDim }));
  await context.close();
}

// ---- 5. screen sizes: nothing overlaps or spills ----
for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640]]) {
  const { page, context } = await open(baseConfig(), { width, height }); const s = await state(page);
  ok(`${width}px wide: no sideways scrolling`, !s.overflowX);
  if (width <= 900) {
    const [a, b] = s.rects;
    ok(`${width}px wide: the two hero cards never cover each other (gap ${(b.top - a.bottom).toFixed(0)}px)`, b.top >= a.bottom - 1 && a.w > 0 && b.w > 0, JSON.stringify(s.rects));
  }
  await context.close();
}
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const cfg = withLogo(); cfg.design.background = { type: "style", style: "aurora" };
  const { page, context } = await open(cfg, { width, height, files: { "logo.png": darkLogo } }); const s = await state(page);
  ok(`${width}px wide with logo and background together: no sideways scrolling, logo shown`, !s.overflowX && s.heroPlate && s.headerPlate);
  await shot(page, `logo-and-aurora-${width}`); await context.close();
}

await browser.close(); server.close(); fs.rmSync(root, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll business brand (logo and background) browser checks passed.");
process.exit(failures ? 1 : 0);

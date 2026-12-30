// The made-up businesses from scripts/fixtures/ai-designer/samples.mjs as finished sites in a real browser. The answers in there were written by Claude in place of the paid AI; everything after them is the real thing.
// Checks: the background runs, no errors, nothing is wider than the screen, all text reads well on what is really behind it, axe finds nothing. Not measured: speed on a real phone.
// Run: PW_FROM=$(npm root -g)/ OUT=/tmp/samples [AXE=/path/axe.min.js] [ONLY=oysters-0] node scripts/manual/ai-designer-samples.mjs
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { factText, judgeDesign, normalizeFacts } from "../../supabase/functions/_shared/ai-designer.mjs";
import { SAMPLES, factsOf } from "../fixtures/ai-designer/samples.mjs";
import { readable } from "../lib/readable.mjs";
import { sampleSite, TEMPLATE } from "../lib/sample-site.mjs";

const { chromium } = createRequire(process.env.PW_FROM ?? import.meta.url)("playwright");
const out = process.env.OUT ?? "/tmp/ai-designer-samples"; const axe = process.env.AXE ? fs.readFileSync(process.env.AXE, "utf8") : "";
let failed = 0; const ok = (name, good, detail = "") => { if (!good) failed += 1; console.log(`${good ? "PASS" : "FAIL"} ${name}${good ? "" : `: ${detail}`}`); };
const headers = Object.fromEntries(fs.readFileSync(`${TEMPLATE}/_headers`, "utf8").split("\n").slice(1, 8).map((l) => l.trim().split(/: (.*)/s)).filter(([k]) => /^[A-Z]/.test(k ?? "")));
headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace("; upgrade-insecure-requests", "");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer((request, response) => {
  const file = path.join(out, new URL(request.url, "http://x").pathname.replace(/\/$/, "/index.html")); const good = file.startsWith(out) && fs.existsSync(file) && fs.statSync(file).isFile();
  response.writeHead(good ? 200 : 404, { ...headers, "content-type": types[path.extname(file)] ?? "text/plain" }); response.end(good ? fs.readFileSync(file) : "");
}).listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

// Simple made-up logos, one per business.
const logos = {
  oysters: `<path d="M200 40C310 40 370 130 350 220 330 310 260 360 200 360S70 310 50 220C30 130 90 40 200 40z" fill="#1f3b45"/><path d="M200 90c-10 70-10 150 0 230M150 105c-35 70-35 140-5 200M250 105c35 70 35 140 5 200" stroke="#f6e9cf" stroke-width="16" fill="none" stroke-linecap="round"/>`,
  chairs: `<path d="M110 50h40v150h120v-70h40v220h-36V250H150v100h-40z" fill="#2f4a3a"/><path d="M300 40c60 50 20 120-40 110" stroke="#2f4a3a" stroke-width="12" fill="none" stroke-linecap="round"/>`,
  driving: `<circle cx="100" cy="90" r="34" fill="#ffcf3f"/><circle cx="200" cy="90" r="34" fill="#ffcf3f"/><circle cx="300" cy="90" r="34" fill="#ffcf3f"/><circle cx="100" cy="310" r="34" fill="#ffcf3f"/><circle cx="200" cy="310" r="34" fill="#ffcf3f"/><path d="M100 90v220M200 90v220M300 90v110H100" stroke="#ffcf3f" stroke-width="24" fill="none"/>`,
};
const studio = await browser.newPage(); const list = [];
for (const [id, sample] of Object.entries(SAMPLES)) {
  const facts = normalizeFacts(factsOf(sample)); const shown = [];
  const png = Buffer.from((await studio.evaluate(async (code) => { const i = new Image(); i.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">${code}</svg>`)}`; await i.decode(); const c = document.createElement("canvas"); c.width = c.height = 400; c.getContext("2d").drawImage(i, 0, 0); return c.toDataURL("image/png"); }, logos[id])).split(",")[1], "base64");
  for (const [n, raw] of sample.designs.entries()) {
    const judged = judgeDesign(raw, facts, list.map((l) => l.mark).filter(Boolean), shown); ok(`${id}-${n}: "${raw.name}" passes every check`, !judged.reasons, judged.reasons?.join(" ")); if (judged.reasons) continue;
    shown.push(judged.design); const name = `${id}-${n}`; const site = sampleSite(judged.design, facts, { logo: "./brand/logo.png" });
    for (const file of site.needs) { fs.mkdirSync(path.dirname(`${out}/${name}/${file}`), { recursive: true }); fs.copyFileSync(`${TEMPLATE}/${file}`, `${out}/${name}/${file}`); }
    if (!fs.existsSync(`${out}/${name}/a11y.css`)) fs.copyFileSync(`${TEMPLATE}/a11y.css`, `${out}/${name}/a11y.css`);
    for (const [file, text] of Object.entries(site.files)) fs.writeFileSync(`${out}/${name}/${file}`, text);
    fs.mkdirSync(`${out}/${name}/brand`, { recursive: true }); fs.writeFileSync(`${out}/${name}/brand/logo.png`, png); list.push({ name, facts: factText(facts) });
  }
}
await studio.close(); fs.mkdirSync(`${out}/shots`, { recursive: true });
const jobs = list.filter((l) => !process.env.ONLY || l.name === process.env.ONLY).flatMap(({ name }) => [["wide", 1440, 900], ["phone", 390, 844]].flatMap(([size, w, h]) => ["index", "services", "about"].map((file) => ({ name, size, w, h, file }))));
const work = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { name, size, w, h, file } = job; const context = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce", hasTouch: w < 500 }); const page = await context.newPage(); const problems = [];
    page.on("pageerror", (e) => problems.push(e.message)); page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text())) problems.push(m.text()); });
    await page.goto(`${base}/${name}/${file}.html`); await page.waitForFunction(() => document.documentElement.dataset.sceneOn, null, { timeout: 30000 }).catch(() => problems.push("the background never started")); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(700);
    const at = `${name} ${file} ${size}`;
    ok(`${at}: the background runs, no errors`, problems.length === 0 && await page.evaluate(() => document.documentElement.dataset.sceneOn) === "yes", problems.join(" | "));
    ok(`${at}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const worst = await readable(page); ok(`${at}: all words read well (${worst[0][0].toFixed(1)})`, worst[0][0] >= 4.5, worst.filter((x) => x[0] < 4.5).slice(0, 4).map((x) => `${x[0].toFixed(1)} ${x[1]}`).join("; "));
    if (axe) { await page.evaluate(axe); const found = await page.evaluate(async () => (await window.axe.run(document, { rules: { "color-contrast": { enabled: false }, "heading-order": { enabled: false } } })).violations.map((v) => `${v.id} ${v.nodes[0].target}`)); ok(`${at}: axe finds nothing`, found.length === 0, found.join(", ")); }
    if (file !== "about") {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" })); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/shots/${name}-${file}-${size}-top.jpg`, type: "jpeg", quality: 85 });
      const tall = await page.evaluate(() => document.documentElement.scrollHeight); let n = 0; for (let top = h * 0.85; top < tall - h * 0.4 && n < 7; top += h * 0.85) { n += 1; await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top); await page.waitForTimeout(150); await page.screenshot({ path: `${out}/shots/${name}-${file}-${size}-${n}.jpg`, type: "jpeg", quality: 80 }); }
    }
    await context.close();
  }
};
await Promise.all([work(), work(), work()]);
await browser.close(); server.close();
console.log(failed ? `\n${failed} check(s) failed. Sites and pictures: ${out}` : `\nAll good. Sites and pictures: ${out}`);
process.exit(failed ? 1 : 0);

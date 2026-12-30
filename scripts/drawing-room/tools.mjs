// The artist's tools, as they lie in the sealed room (/mnt/session/uploads/tools.mjs). scripts/build-drawing-tools.mjs packs this file and everything it needs into one.
//   node tools.mjs check            only the rules, no pictures
//   node tools.mjs look             pictures from top to bottom on a wide screen and a phone; look 0.4 = one place; --wide / --phone = one kind; --photos = with sample photos and reviews
//   node tools.mjs pack             check, look, and hand the page over
// Folders can be set for our own tests: DRAWING_SITE, DRAWING_FACTS, DRAWING_OUT, DRAWING_LOOKS.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { parse } from "acorn";
import { DRAWN_LIMITS, drawnDocument, drawnFiles, siteFacts } from "../../supabase/functions/_shared/drawn-site.mjs";
import { judgeDrawing, PRINT } from "../../supabase/functions/_shared/drawing-judge.mjs";
import { factText, normalizeFacts } from "../../supabase/functions/_shared/site-ideas.mjs";
/* global LEAD_FORM */
// On a client's site our chat window stands at the end of the page too. It is hidden here, but a drawing that takes "every section" or "every button" of the page trips over it right away.
const CHAT = '<button class="nxq-ask-launch" hidden>Ask</button><section class="nxq-ask-panel" hidden><div class="nxq-ask-head"><h2>Ask</h2></div><form class="nxq-ask-form"><input type="text"><button>Ask</button></form></section>';

const env = process.env; const SITE = env.DRAWING_SITE || "/home/work/site"; const OUT = env.DRAWING_OUT || "/mnt/session/outputs"; const LOOKS = env.DRAWING_LOOKS || "/home/work/looks";
const raw = JSON.parse(fs.readFileSync(env.DRAWING_FACTS || "/mnt/session/uploads/facts.json", "utf8")); const facts = normalizeFacts(raw);
const [command = "look", ...rest] = process.argv.slice(2); const flag = (name) => rest.includes(`--${name}`); const place = rest.map(Number).find((n) => n >= 0 && n <= 1);
const SCREENS = { wide: { width: 1360, height: 850 }, phone: { width: 390, height: 844 } }; const MOST = 12; // screens from top to bottom

function readFiles() {
  const files = {};
  for (const name of fs.existsSync(SITE) ? fs.readdirSync(SITE) : []) if (/\.(?:html|css|js|json|txt|woff2)$/.test(name)) files[name] = name.endsWith(".woff2") ? fs.readFileSync(path.join(SITE, name)).toString("base64") : fs.readFileSync(path.join(SITE, name), "utf8");
  return files;
}
// Every font family brings its licence along: it has to travel with the files.
function addLicences(files) {
  if (files["fonts-licence.txt"] || !Object.keys(files).some((n) => n.endsWith(".woff2"))) return files;
  const from = path.resolve(SITE, "../node_modules/@fontsource"); let text = "";
  for (const family of fs.existsSync(from) ? fs.readdirSync(from) : []) if (Object.keys(files).some((n) => n.startsWith(`${family}-`)) && fs.existsSync(path.join(from, family, "LICENSE"))) text += `${family}\n\n${fs.readFileSync(path.join(from, family, "LICENSE"), "utf8")}\n\n`;
  return text ? { ...files, "fonts-licence.txt": text.slice(0, DRAWN_LIMITS.licence) } : files;
}
const judge = (files, prints = []) => judgeDrawing(files, { parse, services: facts.services, facts: factText(facts), trade: facts.type, prints });

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".woff2": "font/woff2", ".jpg": "image/svg+xml" };
const SAMPLE = (n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><rect width="1200" height="900" fill="${["#8a8f86", "#a39a8c", "#77828a"][n % 3]}"/><path d="M0 620 L380 420 L700 640 L940 500 L1200 660 V900 H0Z" fill="#0003"/></svg>`;
async function serve(files, photos) {
  const items = (list) => ({ items: photos ? list : [] });
  const config = { business: { name: facts.name, phone: "555 010 2000", email: "hello@example.com", serviceArea: facts.area }, services: facts.services.map((title) => ({ title })), gallery: items([1, 2, 3].map((n) => ({ src: `./gallery/sample-${n}.jpg`, alt: "Sample photo" }))), reviews: items([{ quote: "A sample review of about this length, so you can see how it sits in the page.", name: "A. Sample" }]), creatorLinks: items([{ label: "Instagram", href: "https://example.com/" }]) };
  const judged = judge(files); const { nodes, look } = judged.drawing ?? (await import("../../supabase/functions/_shared/drawn-site.mjs")).checkDrawing(files, { parse }); if (!nodes?.length || !look?.colors?.paper) return { problems: judged.reasons };
  const site = siteFacts(config, { pageIds: facts.pages, parts: raw.parts }); const pages = new Map([["/index.html", drawnDocument(files, nodes, site, { look, ours: ["./lead-form.js"] }).replace('<script type="module" src="./drawn/site.js">', (own) => `${CHAT}\n    ${own}`)], ["/lead-form.js", LEAD_FORM], ["/site.config.js", 'export const siteConfig = { leads: { enabled: true, endpoint: "https://example.com/", formKey: "sample" } };']]);
  for (const f of drawnFiles(files, look)) pages.set(`/${f.path}`, f.base64 ? Buffer.from(f.base64, "base64") : f.text); [1, 2, 3].forEach((n) => pages.set(`/gallery/sample-${n}.jpg`, SAMPLE(n)));
  const server = http.createServer((req, res) => { const name = req.url.split("?")[0]; const found = pages.get(name === "/" ? "/index.html" : name); res.writeHead(found ? 200 : 404, { "Content-Type": TYPES[path.extname(name)] ?? TYPES[".html"] }); res.end(found ?? ""); });
  await new Promise((done) => { server.listen(0, "127.0.0.1", done); }); return { server, address: `http://127.0.0.1:${server.address().port}/`, problems: judged.reasons ?? [] };
}
function playwright() {
  const from = [import.meta.url, "/", ...(env.NODE_PATH ? env.NODE_PATH.split(":").map((p) => `${p}/x.js`) : [])]; try { from.push(`${execSync("npm root -g", { encoding: "utf8" }).trim()}/x.js`); } catch { /* no npm: the others may still know */ }
  for (const base of from) try { return createRequire(base.startsWith("/") ? path.resolve(base, base.endsWith(".js") ? "" : "x.js") : base)("playwright"); } catch { /* next */ }
  throw new Error("no browser tool here");
}
async function look(files, { screens = ["wide", "phone"], at = null, photos = false } = {}) {
  const served = await serve(files, photos); if (!served.server) return { problems: served.problems, notes: [], shots: {}, prints: [] };
  const browser = await playwright().chromium.launch(); const problems = []; const notes = []; const shots = {}; const prints = [];
  try {
    const one = async (kind) => {
      const context = await browser.newContext({ viewport: SCREENS[kind], isMobile: kind === "phone", hasTouch: kind === "phone", deviceScaleFactor: 1 }); const page = await context.newPage(); const bad = [];
      page.on("pageerror", (e) => bad.push(e.message.slice(0, 200))); page.on("console", (m) => { if (m.type() === "error") bad.push(m.text().slice(0, 200)); }); page.on("request", (r) => { if (!/^(?:http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) bad.push(`asked for ${r.url().slice(0, 100)}`); });
      const started = Date.now(); await page.goto(served.address, { waitUntil: "load", timeout: 30_000 });
      const ready = await page.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: 15_000 }).then(() => Date.now() - started, () => 0); if (!ready) problems.push(`${kind}: the page never said it was ready.`);
      const height = await page.evaluate(() => document.documentElement.scrollHeight); const most = Math.max(0, height - SCREENS[kind].height); const high = SCREENS[kind].height; const parts = Math.min(MOST, Math.max(1, Math.ceil((height - 8) / high))); const stops = at === null ? Array.from({ length: parts }, (_, i) => Math.min(most, i * high)) : [Math.round(most * at)]; shots[kind] = [];
      for (const stop of stops) {
        // walked there, not jumped: things that follow the scrolling have to arrive
        const from = await page.evaluate(() => scrollY); for (let i = 1; i <= 8; i += 1) { await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), from + (stop - from) * i / 8); await page.waitForTimeout(40); }
        await page.waitForTimeout(900); const twice = at === null && parts > 1 && shots[kind].length === parts - 1 && parts * high >= height ? parts * high - height : 0; // the last screen without what the one before it showed already
        const png = await page.screenshot({ type: "jpeg", quality: 64, clip: { x: 0, y: twice, width: SCREENS[kind].width, height: high - twice } }); shots[kind].push(png); fs.mkdirSync(LOOKS, { recursive: true }); fs.writeFileSync(path.join(LOOKS, `${kind}-${at === null ? shots[kind].length : at}.jpg`), png);
      }
      const seen = await page.evaluate(() => {
        const wide = document.documentElement.scrollWidth - innerWidth; const small = []; const low = [];
        for (const n of document.querySelectorAll("p, li, a, button, label, span, dd, blockquote, td")) { const box = n.getBoundingClientRect(); const own = [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()); if (!box.width || !own || n.closest("[aria-hidden=true], svg, .skip-link")) continue; if (parseFloat(getComputedStyle(n).fontSize) < 14) small.push(n.textContent.trim().slice(0, 30)); }
        for (const n of document.querySelectorAll("a, button")) { const box = n.getBoundingClientRect(); if (box.height && box.height < 40 && getComputedStyle(n).display !== "inline" && !n.closest(".skip-link")) low.push(n.textContent.trim().slice(0, 30)); }
        return { wide, small: small.slice(0, 3), low: low.slice(0, 3), form: document.querySelectorAll("#nxq-lead-form").length };
      });
      if (seen.wide > 1) problems.push(`${kind}: the page is ${seen.wide} pixels wider than the screen.`); if (seen.small.length) problems.push(`${kind}: text smaller than 14 pixels ("${seen.small.join('", "')}").`); if (kind === "phone" && seen.low.length) problems.push(`phone: links or buttons lower than 40 pixels ("${seen.low.join('", "')}").`); if (!seen.form) problems.push("The contact form did not appear in its slot.");
      if (height > high * MOST) problems.push(`${kind}: the page is too long (${height} pixels, ${high * MOST} at most).`);
      const frames = await page.evaluate(() => new Promise((done) => { let n = 0; let y = 0; const t = performance.now(); const go = () => { n += 1; y += 14; scrollTo({ top: y, behavior: "instant" }); if (performance.now() - t < 1500) requestAnimationFrame(go); else done(Math.round(n / 1.5)); }; scrollTo({ top: 0, behavior: "instant" }); requestAnimationFrame(go); }));
      notes.push(`${kind}: ${height} pixels long, ready after ${(ready / 1000).toFixed(1)} s, ${frames} pictures a second while scrolling (this computer has no graphics chip)`);
      if (bad.length) problems.push(`${kind}: ${[...new Set(bad)].slice(0, 3).join(" | ")}`);
      if (kind === "wide" && at === null) for (const shot of [shots.wide[0], shots.wide[Math.floor(shots.wide.length / 2)]]) prints.push(await page.evaluate(async ({ data, w, h }) => { const image = document.createElement("img"); image.src = `data:image/jpeg;base64,${data}`; await image.decode(); const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; const half = document.createElement("canvas"); half.width = w * 8; half.height = h * 8; half.getContext("2d").drawImage(image, 0, 0, w * 8, h * 8); x.drawImage(half, 0, 0, w, h); return [...x.getImageData(0, 0, w, h).data].filter((_, i) => i % 4 < 3).map((v) => Math.min(15, Math.round(v / 17)).toString(16)).join(""); }, { data: shot.toString("base64"), w: PRINT.wide, h: PRINT.high }));
      await context.close();
    };
    // standing still for people who asked for that: every word still has to be there
    const still = async () => { const context = await browser.newContext({ viewport: SCREENS.wide, reducedMotion: "reduce" }); const page = await context.newPage(); const bad = []; page.on("pageerror", (e) => bad.push(e.message.slice(0, 200))); await page.goto(served.address); if (!await page.waitForFunction(() => document.documentElement.dataset.ready, null, { timeout: 20_000 }).then(() => true, () => false) || bad.length) problems.push(`With reduced motion the page does not get ready. ${bad[0] ?? ""}`); await context.close(); };
    await Promise.all([...screens.map(one), ...(at === null && screens.length === 2 ? [still()] : [])]);
  } finally { await browser.close(); served.server.close(); }
  return { problems: [...served.problems, ...problems], notes, shots, prints };
}

const files = addLicences(readFiles()); const list = (title, lines) => { if (lines.length) console.log(`${title}\n${lines.map((l) => `- ${l}`).join("\n")}`); };
if (command === "check") { const { reasons = [] } = judge(files); list("TO FIX", reasons); if (!reasons.length) console.log("The rules are fine. Now look at it."); }
else if (command === "look" || command === "pack") {
  const done = await look(files, command === "pack" ? {} : { screens: flag("wide") ? ["wide"] : flag("phone") ? ["phone"] : undefined, at: place ?? null, photos: flag("photos") });
  list("SEEN", done.notes); list("TO FIX", done.problems); const saved = Object.entries(done.shots).flatMap(([kind, all]) => all.map((_, i) => `${LOOKS}/${kind}-${place ?? i + 1}.jpg`));
  if (command === "look") console.log(saved.length ? `Pictures: ${saved.join(" ")}` : "Nothing to show yet.");
  else if (done.problems.length) { console.log("NOT handed over. Fix the points above and pack again."); process.exitCode = 1; }
  else {
    fs.mkdirSync(OUT, { recursive: true }); const pictures = Object.fromEntries(Object.entries(done.shots).map(([kind, all]) => [kind, all.map((b) => b.toString("base64"))]));
    fs.writeFileSync(path.join(OUT, "drawing.json"), JSON.stringify({ v: 1, files, prints: done.prints, pictures, notes: done.notes })); console.log("HANDED OVER. Only the last packed version counts.");
  }
} else console.log("check, look or pack");

// "Does it look right?" harness for a built client site or the example sites (manual, not run by CI: it needs Playwright and a browser).
//   node scripts/manual/site-quality-check.mjs --examples            checks every example under public/examples (served at /examples/<slug>/)
//   node scripts/manual/site-quality-check.mjs <site folder>         checks one built site folder (index.html, site.config.js, ...)
//   SHOT=<folder> saves a screenshot of every page at both sizes.   PW_FROM / CHROMIUM work like the other scripts in this folder.
// Each page is opened at laptop (1280) and phone (390) width. FAIL (exit code 1): script or console errors, sideways scrolling, text that fails contrast by a clear margin,
// pictures with no description. WARN (listed, not failing): text under 12px, tap targets under 40px on the phone, very long headlines.
// Contrast is APPROXIMATE: it walks up to the first solid background colour and skips text sitting on a gradient or picture, so it can miss problems but only flags clear ones.
// It is an aid for judging a site quickly, not a replacement for looking at it and not an accessibility certificate.
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const require = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/");
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const examples = args.includes("--examples");
const target = args.find((a) => !a.startsWith("--"));
if (!examples && !target) { console.log("usage: site-quality-check.mjs --examples | <site folder>"); process.exit(2); }

const root = examples ? path.resolve("public") : path.resolve(target);
const sites = examples
  ? fs.readdirSync(path.join(root, "examples"), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "thumbs").map((d) => ({ name: d.name, url: `/examples/${d.name}/`, dir: path.join(root, "examples", d.name) }))
  : [{ name: path.basename(root), url: "/", dir: root }];
const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let f = path.join(root, u); if (!f.startsWith(root)) { res.statusCode = 403; return res.end(); }
  if (f.endsWith("/") || (fs.existsSync(f) && fs.statSync(f).isDirectory())) f = path.join(f, "index.html");
  if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.setHeader("content-type", types[path.extname(f)] || "application/octet-stream"); return res.end(fs.readFileSync(f)); }
  res.statusCode = 404; res.end("not found");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined }).catch(() => chromium.launch());

// Runs inside the page. Returns plain numbers and short descriptions only.
const inspect = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  // First solid background up the tree; null when a gradient or picture is in the way (then the text is skipped).
  const backdrop = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.backgroundImage !== "none") return null; const bg = parse(cs.backgroundColor); if (bg && bg.a > 0) { layers.push(bg); if (bg.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; const html = parse(getComputedStyle(document.documentElement).backgroundColor); if (html && html.a > 0) base = html; for (const l of layers.reverse()) base = over(l, base); return base; };
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); let op = 1; for (let n = el; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && op > 0.05; };
  const out = { overflow: document.documentElement.scrollWidth > innerWidth + 1, lowContrast: [], tiny: [], smallTargets: [], imagesNoAlt: 0, longHeadline: "" };
  const seen = new Set();
  for (const el of document.querySelectorAll("h1,h2,h3,p,li,a,button,span,small,label,blockquote,figcaption,strong")) {
    if (!visible(el) || ![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
    const cs = getComputedStyle(el); const size = parseFloat(cs.fontSize); const bold = Number(cs.fontWeight) >= 700; const label = (el.textContent || "").trim().slice(0, 30);
    // An element hidden by a collapsed or off-screen ancestor still has a size; only judge what is in the layout.
    const fg = parse(cs.color); const bg = backdrop(el);
    if (fg && bg && Number(cs.opacity) >= 0.99) {
      const eff = over({ ...fg, a: fg.a }, bg); const L1 = lum(eff), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const large = size >= 24 || (size >= 18.66 && bold); const need = large ? 3 : 4.5;
      if (ratio < need - 0.3) { const key = `${label}|${ratio.toFixed(1)}`; if (!seen.has(key)) { seen.add(key); out.lowContrast.push(`${label} (${ratio.toFixed(1)}:1, needs ${need})`); } }
    }
    if (size < 12 && out.tiny.length < 8) out.tiny.push(`${label} (${size.toFixed(1)}px)`);
  }
  if (innerWidth < 600) for (const el of document.querySelectorAll("a[href],button")) { if (!visible(el) || el.closest(".sr-only, .demo-banner")) continue; const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) continue; if (r.height < 40 && r.width < 200 && !el.closest("footer") && out.smallTargets.length < 8) out.smallTargets.push(`${(el.textContent || el.getAttribute("aria-label") || "?").trim().slice(0, 24)} (${Math.round(r.width)}x${Math.round(r.height)})`); }
  out.imagesNoAlt = [...document.querySelectorAll("img")].filter((i) => visible(i) && i.getAttribute("alt") === null).length;
  const h1 = document.querySelector("h1"); if (h1 && h1.textContent.trim().length > 120) out.longHeadline = h1.textContent.trim().slice(0, 40);
  return out;
};

let failures = 0, warnings = 0;
for (const site of sites) {
  const pages = fs.readdirSync(site.dir).filter((f) => f.endsWith(".html") && !/^(404|privacy|terms|accessibility)\.html$/.test(f));
  for (const page of pages) for (const [label, width, height] of [["laptop", 1280, 800], ["phone", 390, 800]]) {
    const ctx = await browser.newContext({ viewport: { width, height } }); const p = await ctx.newPage(); const problems = []; const foreign = [];
    p.on("pageerror", (e) => problems.push(`script error: ${e.message}`)); p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console error: ${m.text().slice(0, 80)}`); });
    p.on("request", (r) => { if (!r.url().startsWith(base)) foreign.push(new URL(r.url()).host); });
    await p.goto(`${base}${site.url}${page === "index.html" ? "" : page}`, { waitUntil: "networkidle" }); await p.waitForTimeout(400);
    // Scroll through the page once so "reveal on scroll" blocks are shown before they are judged.
    // (instant jumps: the sites use smooth scrolling, which a quick loop would never finish)
    await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 150)); } scrollTo({ top: 0, behavior: 'instant' }); }); await p.waitForTimeout(1000);
    const r = await p.evaluate(inspect);
    if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await p.screenshot({ path: path.join(process.env.SHOT, `${site.name}-${page.replace(".html", "")}-${label}.png`), fullPage: true }); }
    const fails = [...problems, ...(r.overflow ? ["sideways scrolling"] : []), ...(r.lowContrast.length ? [`low contrast: ${r.lowContrast.slice(0, 3).join("; ")}${r.lowContrast.length > 3 ? ` (+${r.lowContrast.length - 3} more)` : ""}`] : []), ...(r.imagesNoAlt ? [`${r.imagesNoAlt} picture(s) without a description`] : [])];
    const warns = [...(r.tiny.length ? [`text under 12px: ${r.tiny.slice(0, 3).join("; ")}`] : []), ...(r.smallTargets.length ? [`small tap targets: ${r.smallTargets.slice(0, 3).join("; ")}`] : []), ...(r.longHeadline ? [`very long headline: ${r.longHeadline}...`] : []), ...(foreign.length ? [`requests to other sites: ${[...new Set(foreign)].join(", ")}`] : [])];
    failures += fails.length; warnings += warns.length;
    console.log(`${fails.length ? "FAIL" : warns.length ? "WARN" : "PASS"}  ${site.name} / ${page} / ${label}${[...fails, ...warns].map((x) => `\n      ${x}`).join("")}`);
    await ctx.close();
  }
}
await browser.close(); server.close();
console.log(failures ? `\n${failures} problem(s) to look at (${warnings} warning(s)).` : `\nNo failures (${warnings} warning(s)).`);
process.exit(failures ? 1 : 0);

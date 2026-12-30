// Regenerates the screenshots shown on /examples (public/examples/thumbs/<slug>.webp) from the built example sites, plus a .png of each creator example for sending by hand (docs/CREATOR_OUTREACH_KIT.md).
// Needs a production build served with serve-dist.mjs, or any plain file server on public/ (the dev server shows the home page at /examples/<slug>/). BASE_URL defaults to http://127.0.0.1:5199. Output is 640x400, so each file stays small.
import { createRequire } from "node:module";
import fs from "node:fs";
import { exampleSites } from "../../src/lib/exampleSites.ts";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" }).catch(() => chromium.launch());
fs.mkdirSync("public/examples/thumbs", { recursive: true });
const only = process.argv.slice(2); // names of the examples to redo; none = all of them
for (const site of exampleSites.filter((s) => !only.length || only.includes(s.slug))) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 0.5 });
  const page = await ctx.newPage();
  await page.goto(`${base}/examples/${site.slug}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  const png = await page.screenshot({ ...(site.audience === "creator" ? { path: `public/examples/thumbs/${site.slug}.png` } : {}), clip: { x: 0, y: 0, width: 1280, height: 800 } });
  // The page uses WebP: the same picture at about a tenth of the size. The browser does the converting.
  await page.goto("about:blank");
  const webp = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    canvas.getContext("2d").drawImage(image, 0, 0);
    let data64 = "";
    for (let quality = 0.88; quality > 0.4; quality -= 0.08) { data64 = canvas.toDataURL("image/webp", quality).split(",")[1]; if (data64.length < 60000) break; } // a busy moving background would make a heavy picture: at most about 45 KB
    return data64;
  }, png.toString("base64"));
  fs.writeFileSync(`public/examples/thumbs/${site.slug}.webp`, Buffer.from(webp, "base64"));
  console.log("saved", site.slug);
  await ctx.close();
}
await browser.close();

// Draws public/app-icon.png (180 x 180, the phone home screen icon) from the logo in public/favicon.svg, on a full square: phones round the corners themselves.
// Run after changing the logo: node scripts/manual/make-app-icon.mjs
import fs from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

const svg = fs.readFileSync("public/favicon.svg", "utf8").replace('rx="44"', 'rx="0"').replace("scale(1.1)", "scale(.86)");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 180, height: 180 } });
await page.setContent(`<style>body{margin:0}svg{display:block;width:180px}</style>${svg}`);
await page.screenshot({ path: "public/app-icon.png" });
await browser.close();

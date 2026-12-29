// Draws public/share.jpg (1200 x 630), the picture people see when they share a link to our own public pages. Words and logo only, no made-up numbers or client work.
// Run after changing the logo or the name: node scripts/manual/make-share-picture.mjs
import fs from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");

const logo = fs.readFileSync("public/favicon.svg", "utf8").replace(/<rect[^>]*>/, "").replace('viewBox="0 0 200 200"', 'viewBox="20 10 160 180"');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>body{margin:0;width:1200px;height:630px;box-sizing:border-box;padding:0 90px;display:flex;align-items:center;gap:70px;color:#f4f1ea;background:radial-gradient(circle at 20% 50%,#2a2212 0,#0b0c10 55%,#07080b 100%)}
svg{width:250px;flex:none}b{display:block;font:600 30px Arial,sans-serif;letter-spacing:9px;color:#d9b75f}h1{margin:22px 0 20px;font:500 66px/1.12 Georgia,"DejaVu Serif",serif}p{margin:0;font:400 28px/1.45 Arial,sans-serif;color:#b9bcc4}</style>
${logo}<div><b>TERIUM WEB</b><h1>Your website should work as hard as your business.</h1><p>We build it, run it and keep improving it.</p></div>`);
await page.screenshot({ path: "public/share.jpg", type: "jpeg", quality: 88 });
await browser.close();

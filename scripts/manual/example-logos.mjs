// Draws the logos of the made-up businesses on /examples (templates/business-v2/demos/logos/<slug>.webp). Simple marks, drawn here, so nothing is borrowed from anyone.
// Run it after changing a mark, then `node scripts/build-example-sites.mjs --write` and `node scripts/manual/example-thumbs.mjs`.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const marks = {
  "corvane-builders": '<g fill="#e8833a"><path d="M60 440V250l110-64v254z"/><path d="M196 440V150l120-70v360z"/><path d="M342 440V210l110 64v166z"/></g><path d="M40 462h432v26H40z" fill="#e8833a"/>',
  "tarrowby-freight": '<g fill="#0f766e"><path d="M40 110h300l66 74H40z"/><path d="M150 214h86v234h-86z"/><path d="M270 236h86l116 106-116 106h-86l84-76v-60z"/></g>',
  "quillmere-law": '<path d="M430 50C250 70 130 190 110 372l-40 82 24 14 44-78c150-10 262-128 292-340z" fill="#7a2e3a"/><path d="M128 388C190 270 270 180 372 116" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round"/><path d="M232 452h210" stroke="#7a2e3a" stroke-width="18" stroke-linecap="round"/>',
  "larkmoor-hotels": '<g fill="none" stroke="#2f5d62" stroke-width="24" stroke-linecap="round"><path d="M70 372a186 186 0 0 1 372 0"/><path d="M142 372a114 114 0 0 1 228 0"/><path d="M40 428h432"/></g><path d="M206 372a50 50 0 0 1 100 0z" fill="#2f5d62"/><path d="M256 128c-28-46-70-58-110-50 40 10 70 30 110 50 40-20 70-40 110-50-40-8-82 4-110 50z" fill="#2f5d62"/>',
  "bluestep-pools": '<g fill="none" stroke="#0b78b5" stroke-width="40" stroke-linecap="round"><path d="M50 392c52-44 84-44 138 0s86 44 138 0 86-44 136 0"/><path d="M50 300c52-44 84-44 138 0s86 44 138 0 86-44 136 0"/></g><g fill="none" stroke="#0b78b5" stroke-width="32" stroke-linecap="round"><path d="M180 232V120a42 42 0 0 1 84 0M320 232V120a42 42 0 0 1 84 0M180 178h140"/></g>',
  "emberwick-barbecue": '<path fill-rule="evenodd" d="M262 36c18 96 140 142 140 284 0 92-64 156-146 156S110 412 110 320c0-62 34-104 70-140 6 34 18 54 40 66-8-84 2-156 42-210zm-4 404c42 0 70-30 70-72 0-50-42-70-52-112-34 32-84 62-84 114 0 42 26 70 66 70z" fill="#ff7a2f"/>',
  "vellumere-nails": '<g fill="#a8577e"><path d="M256 250c-52-64-52-140 0-204 52 64 52 140 0 204z"/><path d="M256 262C176 246 124 190 118 108c78 20 130 74 138 154zM256 262c80-16 132-72 138-154-78 20-130 74-138 154z"/><path d="M250 284c-70 36-146 28-206-24 68-38 142-34 206 24zM262 284c70 36 146 28 206-24-68-38-142-34-206 24z"/><path d="M246 300h20v170h-20z"/></g>',
  "sudsworth-pet-grooming": '<g fill="#d9527a"><ellipse cx="256" cy="344" rx="112" ry="92"/><ellipse cx="96" cy="236" rx="46" ry="60" transform="rotate(-24 96 236)"/><ellipse cx="198" cy="152" rx="48" ry="64" transform="rotate(-8 198 152)"/><ellipse cx="314" cy="152" rx="48" ry="64" transform="rotate(8 314 152)"/><ellipse cx="416" cy="236" rx="46" ry="60" transform="rotate(24 416 236)"/></g>',
  "glosswell-detailing": '<g fill="#e9eef5"><path d="M256 40c18 128 60 178 196 200-136 22-178 72-196 200-18-128-60-178-196-200C196 218 238 168 256 40z"/><path d="M414 350c8 46 22 62 66 70-44 8-58 24-66 70-8-46-22-62-66-70 44-8 58-24 66-70z"/></g>',
  "nightwick-barbers": '<path d="M330 60a200 200 0 1 0 122 300A168 168 0 0 1 330 60z" fill="#ff5fa2"/><path d="M392 92c8 54 26 74 80 82-54 8-72 28-80 82-8-54-26-74-80-82 54-8 72-28 80-82z" fill="#ff5fa2"/>',
};
const browser = await chromium.launch();
const page = await browser.newPage();
fs.mkdirSync("templates/business-v2/demos/logos", { recursive: true });
for (const [slug, mark] of Object.entries(marks)) {
  const webp = await page.evaluate(async (svg) => {
    const image = new Image();
    image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 512 });
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.92).split(",")[1];
  }, `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${mark}</svg>`);
  fs.writeFileSync(`templates/business-v2/demos/logos/${slug}.webp`, Buffer.from(webp, "base64"));
}
await browser.close();
console.log(`drew ${Object.keys(marks).length} logos`);

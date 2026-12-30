// Real-browser check of the client's logo and background card via harness/site-brand.html (in-memory fakes of the brand functions and the uploader, no network), 2026-12-02.
// Needs the dev server (see scripts/manual/README.md). SHOT=dir saves screenshots. AXE=path/to/axe.min.js adds the accessibility scan.
// Covers: the five background choices (the picture one waits for a picture), wrong files refused in plain words (SVG, GIF, PDF), the rights and "soft" ticks, a see-through logo that
// stays see-through after shrinking, big photos shrunk below the builder's limit, a big PNG background turned into a JPEG, upload and database failures, the safety-check wording,
// the owner's hide, remove, the show-name switch, honest "next update" wording, keyboard and labels, 390/360 px and axe.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" }).catch(() => chromium.launch());
const pageErrors = [];
const dialogs = [];
const axeSource = process.env.AXE && fs.existsSync(process.env.AXE) ? fs.readFileSync(process.env.AXE, "utf8") : "";
async function open(width = 1000) {
  const ctx = await browser.newContext({ viewport: { width, height: 1300 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") pageErrors.push(`console: ${m.text()}`); });
  page.on("dialog", (dialog) => { dialogs.push(dialog.message()); void dialog.accept(); });
  await page.goto(`${base}/scripts/manual/harness/site-brand.html`, { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="site-brand-logo"]');
  return { page, ctx };
}
// builds a real picture in the browser: size, type, optional see-through left half, optional noise (noise makes a PNG/JPEG big)
async function makeImage(page, name, width, height, type, { noisy = false, seeThrough = false } = {}) {
  const base64 = await page.evaluate(async ([w, h, t, n, see]) => {
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d"); const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4; const v = n ? Math.random() * 255 : 120;
      img.data[i] = v; img.data[i + 1] = n ? Math.random() * 255 : 160; img.data[i + 2] = n ? Math.random() * 255 : 90;
      img.data[i + 3] = see && x < w / 2 ? 0 : 255;
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, t, 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, [width, height, type, noisy, seeThrough]);
  return { name, mimeType: type, buffer: Buffer.from(base64, "base64") };
}
const sim = (page) => page.evaluate(() => JSON.parse(JSON.stringify({ ...window.brandSim, files: undefined, scan: undefined, hide: undefined })));
const text = async (page, id) => ((await page.getByTestId(id).textContent().catch(() => "")) || "");

// ---------- start: nothing saved yet
let { page, ctx } = await open();
const body = async () => (await page.locator("body").textContent()) || "";
ok("it loads with the card, a plain explanation and the 'next time your site is updated' promise (no 'right away')", /Your logo and background/.test(await body()) && /next time it is updated/.test(await body()) && !/right away/.test(await body()));
const radios = page.getByRole("radio");
ok("five background choices, each with a name a screen reader can read", (await radios.count()) === 5 && (await page.getByRole("radio", { name: /Soft glow/ }).count()) === 1 && (await page.getByRole("radio", { name: /My own picture/ }).count()) === 1);
ok("'Keep the normal look' starts chosen; 'My own picture' is disabled and says to upload first", (await page.getByRole("radio", { name: /Keep the normal look/ }).isChecked()) && (await page.getByRole("radio", { name: /My own picture/ }).isDisabled()) && /Upload a picture below first/.test(await body()));
ok("show my name next to my logo starts ticked", await page.getByLabel(/Show my business name next to my logo/).isChecked());
ok("no 'Check picture status' button until something is saved", (await page.getByRole("button", { name: "Check picture status" }).count()) === 0);

// ---------- built-in looks (we make them)
await page.getByRole("radio", { name: /Soft glow/ }).check();
await page.waitForTimeout(150);
ok("choosing a built-in look saves it, shows the choice and says when it appears", (await page.getByRole("radio", { name: /Soft glow/ }).isChecked()) && (await sim(page)).calls.some((c) => c === 'settings:{"backgroundMode":"aurora"}') && /next time your site is updated/.test(await body()));
await page.getByRole("radio", { name: /Fine grid/ }).check(); await page.waitForTimeout(100);
ok("changing the look again is saved and only one is chosen", (await page.getByRole("radio", { name: /Fine grid/ }).isChecked()) && !(await page.getByRole("radio", { name: /Soft glow/ }).isChecked()));

// ---------- wrong files are refused in plain words and nothing is queued
const logoInput = page.locator("#brand-file-logo");
for (const [file, pattern] of [
  [{ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'></svg>") }, /SVG pictures are not supported/],
  [{ name: "logo.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") }, /choose a PNG, JPG or WebP/],
  [{ name: "logo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") }, /choose a PNG, JPG or WebP/],
]) {
  await logoInput.setInputFiles(file); await page.waitForTimeout(150);
  ok(`a ${file.name.split(".")[1].toUpperCase()} is refused in plain words and nothing is queued`, pattern.test(await text(page, "site-brand-logo")) && (await page.getByTestId("site-brand-picked-logo").count()) === 0);
}
await logoInput.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not really a picture") }); await page.waitForTimeout(200);
ok("a file that says PNG but cannot be read as a picture is refused", /could not be read as a picture|could not be read/.test(await text(page, "site-brand-logo")) && (await page.getByTestId("site-brand-picked-logo").count()) === 0);

// ---------- a small logo: advice, both ticks, saved as the same type
await logoInput.setInputFiles(await makeImage(page, "small-logo.png", 600, 200, "image/png", { seeThrough: true })); await page.waitForTimeout(250);
ok("a picked logo shows its size and honest advice, and Save stays disabled", /600 × 200 pixels/.test(await text(page, "site-brand-picked-logo")) && /small|soft/i.test(await text(page, "site-brand-picked-logo")) && (await page.getByRole("button", { name: "Save my logo" }).isDisabled()));
await page.getByLabel(/This picture is mine/).first().check();
ok("with only the rights tick a SMALL logo still cannot be saved (it also needs the 'may look soft' tick)", (await page.getByRole("button", { name: "Save my logo" }).isDisabled()) && /small and will look soft|soft/i.test(await text(page, "site-brand-reason-logo")));
await page.getByLabel(/I understand it may look soft/).first().check();
ok("with both ticks the logo can be saved", await page.getByRole("button", { name: "Save my logo" }).isEnabled());
await page.getByRole("button", { name: "Save my logo" }).click(); await page.waitForTimeout(400);
let state = await sim(page);
ok("the logo is uploaded once, still a PNG, and still see-through where it was", state.uploads.length === 1 && state.uploads[0].type === "image/png" && state.uploads[0].cornerAlpha === 0, JSON.stringify(state.uploads));
ok("the saved logo appears with the 'being checked' wording and a plain promise about the next update", /small-logo\.png/.test(await text(page, "site-brand-logo")) && /Being checked for safety/.test(await text(page, "site-brand-logo")) && /checked for safety, then it shows on your website the next time your site is updated/.test(await body()));
ok("the picked row is gone after saving, and a status button appears", (await page.getByTestId("site-brand-picked-logo").count()) === 0 && (await page.getByRole("button", { name: "Check picture status" }).count()) === 1);
await page.evaluate(() => window.brandSim.scan("logo", "clean", true));
await page.getByRole("button", { name: "Check picture status" }).click(); await page.waitForTimeout(250);
ok("after the safety check the logo says it is ready and when it shows", /Ready\. It shows on your website the next time your site is updated/.test(await text(page, "site-brand-logo")));
await page.evaluate(() => window.brandSim.hide("logo", true));
await page.getByRole("button", { name: "Check picture status" }).click(); await page.waitForTimeout(250);
ok("if the owner hides it, the client is told plainly and how to ask", /Hidden for now by your Terium team/.test(await text(page, "site-brand-logo")) && /Message us/.test(await text(page, "site-brand-logo")));
await page.evaluate(() => window.brandSim.hide("logo", false));

// ---------- a big logo keeps its see-through areas while it is shrunk
await logoInput.setInputFiles(await makeImage(page, "big-logo.png", 3200, 1000, "image/png", { seeThrough: true })); await page.waitForTimeout(500);
ok("a big logo is shown with 'great' advice and no soft tick", /3200 × 1000 pixels/.test(await text(page, "site-brand-picked-logo")) && (await page.getByLabel(/I understand it may look soft/).count()) === 0);
await page.getByLabel(/This picture is mine/).first().check();
await page.getByRole("button", { name: "Save my logo" }).click(); await page.waitForTimeout(700);
state = await sim(page); const bigLogo = state.uploads[state.uploads.length - 1];
ok("a big PNG logo is shrunk to 2400 px wide, stays a PNG and keeps its see-through corner", bigLogo.width === 2400 && bigLogo.type === "image/png" && bigLogo.cornerAlpha === 0 && bigLogo.size <= 8 * 1024 * 1024, JSON.stringify(bigLogo));
ok("choosing a new logo replaces the old one (one logo only)", /big-logo\.png/.test(await text(page, "site-brand-logo")) && !/small-logo\.png/.test(await text(page, "site-brand-logo")));

// ---------- upload and database failures
await logoInput.setInputFiles(await makeImage(page, "fail-logo.png", 2200, 700, "image/png")); await page.waitForTimeout(250);
await page.getByLabel(/This picture is mine/).first().check();
await page.getByRole("button", { name: "Save my logo" }).click(); await page.waitForTimeout(350);
state = await sim(page);
ok("an upload failure shows a calm message and nothing is saved", /Nothing was saved/.test(await body()) && !state.calls.some((c) => c.startsWith("save:logo") && c.includes("fail")) && (await page.getByTestId("site-brand-picked-logo").count()) === 1);
await logoInput.setInputFiles(await makeImage(page, "refused-logo.png", 2200, 700, "image/png")); await page.waitForTimeout(250);
await page.getByLabel(/This picture is mine/).first().check();
await page.evaluate(() => { window.brandSim.failNextSave = "duplicate key value violates unique constraint client_site_photos_one_logo_idx at /srv/db"; });
await page.getByRole("button", { name: "Save my logo" }).click(); await page.waitForTimeout(350);
ok("a database refusal shows a friendly sentence and NEVER the server's own words; the picture stays so the client can retry", /Nothing was changed; please try again/.test(await body()) && !/constraint|duplicate|srv/.test(await body()) && (await page.getByTestId("site-brand-picked-logo").count()) === 1);
await page.getByRole("button", { name: "Save my logo" }).click(); await page.waitForTimeout(400);
ok("the retry works and the old logo is replaced", /refused-logo\.png/.test(await text(page, "site-brand-logo")) && /next time your site is updated/.test(await body()));

// ---------- the background picture
const bgInput = page.locator("#brand-file-background");
await bgInput.setInputFiles(await makeImage(page, "photo.jpg", 5000, 3000, "image/jpeg", { noisy: true })); await page.waitForTimeout(900);
ok("a huge photo background shows its size and 'great' advice", /5000 × 3000 pixels/.test(await text(page, "site-brand-picked-background")));
ok("Save my background picture needs the rights tick", await page.getByRole("button", { name: "Save my background picture" }).isDisabled());
await page.getByLabel(/This picture is mine/).last().check();
await page.getByRole("button", { name: "Save my background picture" }).click(); await page.waitForTimeout(1500);
state = await sim(page); const photo = state.uploads[state.uploads.length - 1];
ok("a 5000 px photo is shrunk to 2400 px, stays a JPEG and is below the builder's 8 MB limit", photo.name === "photo.jpg" && photo.width === 2400 && photo.height === 1440 && photo.type === "image/jpeg" && photo.size <= 8 * 1024 * 1024, JSON.stringify(photo));
ok("saving a background picture switches the site to 'My own picture' and unlocks that choice", (await page.getByRole("radio", { name: /My own picture/ }).isChecked()) && (await page.getByRole("radio", { name: /My own picture/ }).isEnabled()));
await bgInput.setInputFiles(await makeImage(page, "wallpaper.png", 3000, 2000, "image/png", { noisy: true })); await page.waitForTimeout(1200);
await page.getByLabel(/This picture is mine/).last().check();
await page.getByRole("button", { name: "Save my background picture" }).click(); await page.waitForTimeout(1800);
state = await sim(page); const wall = state.uploads[state.uploads.length - 1];
ok("a big PNG background (a photo) is turned into a smaller JPEG and replaces the old background", wall.type === "image/jpeg" && wall.name === "wallpaper.jpg" && wall.size <= 8 * 1024 * 1024 && /wallpaper\.jpg/.test(await text(page, "site-brand-background")), JSON.stringify(wall));

// ---------- switching between my picture and the built-in looks, show-name, remove
await page.getByRole("radio", { name: /Spotlight/ }).check(); await page.waitForTimeout(150);
ok("switching to a built-in look keeps the saved picture listed (it is not deleted)", /wallpaper\.jpg/.test(await text(page, "site-brand-background")) && (await page.getByRole("radio", { name: /Spotlight/ }).isChecked()));
await page.getByRole("radio", { name: /My own picture/ }).check(); await page.waitForTimeout(150);
ok("and 'My own picture' can be chosen again", await page.getByRole("radio", { name: /My own picture/ }).isChecked());
await page.getByLabel(/Show my business name next to my logo/).uncheck(); await page.waitForTimeout(150);
ok("the show-name switch is saved", (await sim(page)).calls.some((c) => c === 'settings:{"logoShowName":false}') && !(await page.getByLabel(/Show my business name next to my logo/).isChecked()));
dialogs.length = 0;
await page.getByRole("button", { name: "Remove picture" }).click(); await page.waitForTimeout(300);
ok("removing the background picture asks first, says the file stays in Files, and puts the site back to the normal look", /file itself stays in your Files/.test(dialogs[0] || "") && /wallpaper\.jpg/.test(await text(page, "site-brand-background")) === false && (await page.getByRole("radio", { name: /Keep the normal look/ }).isChecked()) && (await page.getByRole("radio", { name: /My own picture/ }).isDisabled()));
await page.getByRole("button", { name: "Remove logo" }).click(); await page.waitForTimeout(300);
ok("removing the logo works and the card goes back to 'choose a picture'", /Choose a picture/.test(await text(page, "site-brand-logo")) && !/refused-logo/.test(await text(page, "site-brand-logo")));

// ---------- keyboard, layout and accessibility
await page.getByRole("radio", { name: /Keep the normal look/ }).focus();
await page.keyboard.press("ArrowDown"); await page.waitForTimeout(200);
ok("the background choices can be changed with the keyboard", await page.getByRole("radio", { name: /Soft glow/ }).isChecked());
ok("every field has a label a screen reader can find", (await page.locator('input[type="file"]:not([id])').count()) === 0 && (await page.locator("input:not([type=hidden])").evaluateAll((els) => els.filter((el) => !(el.labels && el.labels.length) && !el.getAttribute("aria-label")).length)) === 0);
if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await page.screenshot({ path: `${process.env.SHOT}/site-brand-1000.png`, fullPage: true }); }
if (axeSource) { await page.evaluate(axeSource); const result = await page.evaluate(() => window.axe.run(document.body)); ok(`axe finds no accessibility violations (${result.violations.map((v) => v.id).join(", ") || "none"})`, result.violations.length === 0); }
await ctx.close();
for (const width of [390, 360]) {
  const { page: p2, ctx: c2 } = await open(width);
  await p2.locator("#brand-file-logo").setInputFiles(await makeImage(p2, "phone.png", 1500, 500, "image/png"));
  await p2.waitForTimeout(300);
  const overflow = await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok(`${width}px wide: no sideways scrolling, with a picture waiting to be saved`, !overflow);
  if (process.env.SHOT && width === 390) await p2.screenshot({ path: `${process.env.SHOT}/site-brand-390.png`, fullPage: true });
  await c2.close();
}
ok("no script errors on any page (a missing picture for the preview is not counted)", pageErrors.filter((e) => !/Failed to load resource|404/.test(e)).length === 0, JSON.stringify(pageErrors.slice(0, 3)));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll site brand card browser checks passed.");
process.exit(failures ? 1 : 0);

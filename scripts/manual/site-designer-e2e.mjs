// Real-browser walk through "Design my website" via harness/site-designer.html: the real step rules with a pretend AI and a pretend drawing room, no network, no login. Computer and phone.
// First it takes the pictures of the handmade driving school with the artist's own tools (about 20 seconds) and keeps them next to the harness, outside git.
// Needs the dev server (see scripts/manual/README.md). SHOT=dir saves screenshots, AXE=path/to/axe.min.js adds the accessibility scan.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { drivingFacts, drivingIdeas } from "../lib/drawn-sample.mjs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199"; const shot = process.env.SHOT; if (shot) fs.mkdirSync(shot, { recursive: true });
const axeSource = process.env.AXE ? fs.readFileSync(process.env.AXE, "utf8") : "";
let failures = 0;
const ok = (name, cond, extra = "") => { if (!cond) failures += 1; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : ` ${extra}`}`); };
{
  const file = new URL("harness/drawn-pictures.json", import.meta.url); const tools = fileURLToPath(new URL("../../supabase/functions/_shared/drawing-tools.mjs", import.meta.url));
  const { DRAWING_TOOLS } = await import(tools); const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drawn-")); fs.cpSync(fileURLToPath(new URL("../fixtures/drawn-driving", import.meta.url)), path.join(dir, "site"), { recursive: true });
  fs.writeFileSync(path.join(dir, "tools.mjs"), DRAWING_TOOLS); fs.writeFileSync(path.join(dir, "facts.json"), JSON.stringify({ ...drivingFacts, answers: [], parts: {} }));
  const pack = () => { const run = spawnSync("node", [path.join(dir, "tools.mjs"), "pack"], { encoding: "utf8", timeout: 110_000, env: { ...process.env, DRAWING_SITE: path.join(dir, "site"), DRAWING_FACTS: path.join(dir, "facts.json"), DRAWING_OUT: path.join(dir, "out"), DRAWING_LOOKS: path.join(dir, "looks") } }); if (!/HANDED OVER/.test(run.stdout)) throw new Error(`no pictures: ${run.stdout} ${run.stderr}`); return JSON.parse(fs.readFileSync(path.join(dir, "out/drawing.json"), "utf8")); };
  const drawing = pack(); const page = path.join(dir, "site/page.html"); fs.writeFileSync(page, fs.readFileSync(page, "utf8").replace("Learn to drive where there’s nothing to hit", "Learn to drive in an empty lot")); const changed = pack();
  fs.writeFileSync(file, JSON.stringify({ facts: drivingFacts, ideas: drivingIdeas, drawing, changed })); fs.rmSync(dir, { recursive: true, force: true });
}
const browser = await chromium.launch(); const errors = [];
async function open(width, query = "") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, isMobile: width < 700, deviceScaleFactor: 1 }); const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}/scripts/manual/harness/site-designer.html${query}`); return { ctx, page };
}
const h1 = (page, text) => page.locator("h1", { hasText: text }).waitFor({ timeout: 30000 });
const button = (page, name) => page.getByRole("button", { name });
async function look(page, name) {
  await page.waitForTimeout(400); // buttons fade to their new color
  if (shot) await page.screenshot({ path: `${shot}/${name}.jpg`, type: "jpeg", quality: 82, fullPage: true });
  ok(`${name}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (axeSource) { await page.evaluate(axeSource); const found = await page.evaluate(async () => (await globalThis.axe.run(document, { exclude: [["iframe"]], runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] })).violations.map((v) => `${v.id}: ${v.nodes[0].target} ${v.nodes[0].failureSummary}`)); ok(`${name}: accessibility scan`, !found.length, found.join("\n").slice(0, 900)); }
}

for (const width of [1280, 390]) {
  const tag = width < 700 ? "phone" : "computer"; const { ctx, page } = await open(width, "?mic=1");
  await h1(page, "Describe your website"); ok(`${tag}: nothing can be sent while the box is empty`, await button(page, "Continue").isDisabled());
  await button(page, "Talk instead").first().click(); await page.evaluate(() => window.__say("We roll a wooden cart to your party and shuck oysters in front of people"));
  await button(page, "Stop").click();
  ok(`${tag}: what is said lands in the box`, /wooden cart to your party/.test(await page.locator("#website-words").inputValue()));
  await page.reload(); await h1(page, "Describe your website"); ok(`${tag}: a reload keeps the words`, /wooden cart/.test(await page.locator("#website-words").inputValue()));
  await page.locator("#website-words").fill("We shuck oysters"); await button(page, "Continue").click(); await page.getByRole("alert").waitFor(); ok(`${tag}: too few words get a friendly sentence`, /Tell us a little more/.test(await page.getByRole("alert").textContent()));
  await page.locator("#website-words").fill(await page.evaluate(() => window.__words)); await look(page, `${tag}-1-describe`);
  await button(page, "Continue").click(); await h1(page, "quick questions"); ok(`${tag}: the new step gets the focus`, await page.evaluate(() => document.activeElement?.tagName === "H1"));
  await page.locator("#website-question-0").fill("That was less scary than I thought."); await look(page, `${tag}-2-questions`);
  await button(page, "Show me three ideas").click(); await h1(page, "Which one feels like you"); const cards = page.locator(".designer-idea-card"); ok(`${tag}: three ideas, one AI call, nothing can be drawn before one is picked`, (await cards.count()) === 3 && (await page.evaluate(() => window.__calls.filter((c) => c === "ideas").length)) === 1 && await button(page, "Pick one first").isDisabled());
  await button(page, "None of these feel right").click(); await page.locator("#website-other-ideas").waitFor(); await cards.first().click(); await look(page, `${tag}-3-ideas`);
  await page.reload(); await h1(page, "Which one feels like you"); ok(`${tag}: after a reload the ideas are still there and nothing is asked again`, (await page.evaluate(() => window.__calls.join())) === "state"); await cards.first().click();
  await button(page, 'Draw "The practice lot"').click(); await h1(page, "Drawing your website"); await look(page, `${tag}-4-drawing`); await page.reload();
  await h1(page, "Here is your home page"); const pictures = page.locator(".design-pictures img"); await pictures.first().waitFor(); ok(`${tag}: a closed page loses nothing, and the drawing is there as pictures from top to bottom`, (await pictures.count()) >= 8 && await pictures.first().evaluate(async (i) => { await i.decode(); return i.naturalWidth > 380; }) && (await page.locator("iframe").count()) === 0);
  ok(`${tag}: it starts with the size of this screen, the other one is a click away`, await page.locator(width < 700 ? ".design-pictures-phone" : ".design-pictures-wide").isVisible()); await look(page, `${tag}-5-drawn`); await button(page, width < 700 ? "Computer" : "Phone").click(); await page.locator(width < 700 ? ".design-pictures-wide" : ".design-pictures-phone").waitFor(); await look(page, `${tag}-5-other-size`);
  const top = () => pictures.first().getAttribute("src"); await button(page, width < 700 ? "Phone" : "Computer").click(); const original = await top();
  await page.locator("#website-change").fill("A shorter headline please"); await button(page, "Change it").click(); await h1(page, "Working on your change"); await look(page, `${tag}-6-working`); await h1(page, "Here is your change"); await pictures.first().waitFor(); const changed = await top();
  await page.getByRole("button", { name: "Before", exact: true }).click(); await page.waitForTimeout(500); ok(`${tag}: the change shows, and before is one click away`, changed !== original && (await top()) === original); await look(page, `${tag}-7-offer`);
  await button(page, "Keep the change").click(); await h1(page, "Here is your home page"); await pictures.first().waitFor(); ok(`${tag}: it is kept and a round is used`, (await top()) === changed && await page.getByText("2 change rounds left").isVisible());
  for (let i = 0; i < 2; i += 1) { await page.locator("#website-change").fill("Again please"); await button(page, "Change it").click(); await h1(page, "Here is your change"); await button(page, "Go back to before").click(); await h1(page, "Here is your home page"); }
  await page.locator("#website-change").fill("One more: bigger prices"); await button(page, "Change it").click(); await page.getByTestId("plan-limit").waitFor();
  ok(`${tag}: past the changes a window says it is not part of the plan`, /not part of your plan/.test(await page.getByTestId("plan-limit").textContent())); await look(page, `${tag}-8-limit`);
  await button(page, "Ask for more changes").click(); await page.getByText("We got your request").waitFor(); ok(`${tag}: the team gets the request with the wish in it, and nothing is agreed`, /More design changes[\s\S]*bigger prices[\s\S]*not agreed to pay/.test(await page.evaluate(() => window.__messages.join())));
  await button(page, "Close").click(); await button(page, "I'm happy").click(); await look(page, `${tag}-9-sure`); await button(page, "Yes, build this one").click(); await h1(page, "Your design is set"); await look(page, `${tag}-10-done`); await ctx.close();
}
const toIdeas = async (page) => { await h1(page, "Describe"); await page.locator("#website-words").fill(await page.evaluate(() => window.__words)); await button(page, "Continue").click(); await h1(page, "quick questions"); await button(page, "Show me three ideas").click(); };
{ const { ctx, page } = await open(1280, "?stopdraw=1"); await toIdeas(page); await h1(page, "Which one"); await page.locator(".designer-idea-card").nth(1).click(); await button(page, "Draw ").click();
  const box = page.getByTestId("plan-limit"); await box.waitFor(); await page.waitForTimeout(300); ok("allowance used up before the drawing: the window names the day it starts again and promises nothing is charged", /not covered by your monthly fee[\s\S]*January 9[\s\S]*Nothing is charged until you say yes/.test(await box.textContent())); if (shot) await page.screenshot({ path: `${shot}/allowance.jpg`, type: "jpeg" });
  await button(page, "Wait until").click(); ok("the ideas stay", (await page.locator(".designer-idea-card").count()) === 3); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?stop=allowance_used&stopat=2"); await toIdeas(page); await page.getByTestId("plan-limit").waitFor(); await button(page, "Wait until").click(); ok("used up before the ideas: there is a way to go on later", await button(page, "Try again").isVisible()); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?fail=1"); await toIdeas(page); await h1(page, "Which one"); await page.locator(".designer-idea-card").first().click(); await button(page, "Draw ").click(); await h1(page, "Drawing your website"); await h1(page, "Which one"); ok("a drawing that never gets good enough is not shown, and the page says so", /not come out good enough/.test(await page.getByRole("alert").textContent())); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?stop=not_paid"); await h1(page, "Describe"); await page.locator("#website-words").fill(await page.evaluate(() => window.__words)); await button(page, "Continue").click(); await page.getByRole("alert").waitFor(); ok("before the first payment nothing starts, and the page says why", /first payment/.test(await page.getByRole("alert").textContent())); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?off=1"); await page.getByTestId("designer-off").waitFor(); ok("switched off: the page says so", (await page.locator("textarea").count()) === 0); await ctx.close(); }
ok("no errors on the page", !errors.length, errors.slice(0, 4).join(" | "));
await browser.close(); console.log(failures ? `\n${failures} failed.` : "\nAll good."); process.exit(failures ? 1 : 0);

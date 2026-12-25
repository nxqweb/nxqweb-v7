// Real-browser walk through "Design my website" via harness/site-designer.html: the real step rules with a pretend AI, no network, no login. Computer and phone.
// Needs the dev server (see scripts/manual/README.md). SHOT=dir saves screenshots, AXE=path/to/axe.min.js adds the accessibility scan.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199"; const shot = process.env.SHOT; if (shot) fs.mkdirSync(shot, { recursive: true });
const axeSource = process.env.AXE ? fs.readFileSync(process.env.AXE, "utf8") : "";
let failures = 0;
const ok = (name, cond, extra = "") => { if (!cond) failures += 1; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : ` ${extra}`}`); };
const browser = await chromium.launch(); const errors = [];
async function open(width, query = "") {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 }, isMobile: width < 700, deviceScaleFactor: 1 }); const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}/scripts/manual/harness/site-designer.html${query}`); return { ctx, page };
}
const h1 = (page, text) => page.locator("h1", { hasText: text }).waitFor({ timeout: 30000 });
const button = (page, name) => page.getByRole("button", { name });
const frame = (page) => page.frameLocator("iframe");
async function look(page, name) {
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
  await page.locator("#website-question-0").fill("Two hours of shucking. We bring our own ice."); await look(page, `${tag}-2-questions`);
  await button(page, "Make my three designs").click(); await h1(page, "Pick the one"); ok(`${tag}: three designs, three AI calls, no more`, (await page.locator(".designer-choice").count()) === 3 && (await page.evaluate(() => window.__calls.filter((c) => c === "design").length)) === 3);
  await page.waitForFunction(() => document.querySelector("iframe")?.contentDocument?.querySelector(".scene-canvas"), null, { timeout: 30000 }); await page.waitForTimeout(1200);
  const seen = []; for (let i = 0; i < 3; i += 1) { await page.locator(".designer-choice").nth(i).click(); await page.waitForTimeout(1500); seen.push(await frame(page).locator("#hero-headline").textContent()); await look(page, `${tag}-3-design-${i + 1}`); }
  ok(`${tag}: each one shows its own website`, new Set(seen).size === 3, seen.join(" | "));
  await page.locator(".designer-choice").nth(1).click(); await button(page, "Services").click(); await page.waitForTimeout(400); ok(`${tag}: the other pages open too, only the ones on this plan`, (await frame(page).locator("#service-grid article").count()) === 3 && (await button(page, "About").count()) === 0);
  await page.reload(); await h1(page, "Pick the one"); ok(`${tag}: after a reload everything is still there and nothing is asked again`, (await page.evaluate(() => window.__calls.join())) === "state"); await page.locator(".designer-choice").nth(1).click();
  await button(page, "Pick ").click(); await h1(page, "Make it yours"); await look(page, `${tag}-4-picked`);
  await page.locator("#website-change").fill("A new small line on top please"); await button(page, "Change it").click(); await h1(page, "Here is your change"); await page.waitForTimeout(900);
  ok(`${tag}: the change shows, and what it was before`, /Changed just for you/.test(await frame(page).locator("#hero-eyebrow").textContent())); await page.getByRole("button", { name: "Before", exact: true }).click(); await page.waitForTimeout(900); ok(`${tag}: before is one click away`, !/Changed just/.test(await frame(page).locator("#hero-eyebrow").textContent())); await look(page, `${tag}-5-offer`);
  await button(page, "Keep the change").click(); await h1(page, "Make it yours"); ok(`${tag}: a round is used`, await page.getByText("2 change rounds left").isVisible());
  for (let i = 0; i < 2; i += 1) { await page.locator("#website-change").fill("Again please"); await button(page, "Change it").click(); await h1(page, "Here is your change"); await button(page, "Go back to before").click(); await h1(page, "Make it yours"); }
  await page.locator("#website-change").fill("One more: bigger prices"); await button(page, "Change it").click(); await page.getByTestId("plan-limit").waitFor();
  ok(`${tag}: past the changes a window says it is not part of the plan`, /not part of your plan/.test(await page.getByTestId("plan-limit").textContent())); await look(page, `${tag}-6-limit`);
  await button(page, "Ask for more changes").click(); await page.getByText("We got your request").waitFor(); ok(`${tag}: the team gets the request with the wish in it, and nothing is agreed`, /More design changes[\s\S]*bigger prices[\s\S]*not agreed to pay/.test(await page.evaluate(() => window.__messages.join())));
  await button(page, "Close").click(); await button(page, "I'm happy").click(); await look(page, `${tag}-7-sure`); await button(page, "Yes, build this one").click(); await h1(page, "Your design is set"); await look(page, `${tag}-8-done`); await ctx.close();
}
{ const { ctx, page } = await open(1280, "?stop=allowance_used&stopat=3"); await h1(page, "Describe"); await page.locator("#website-words").fill(await page.evaluate(() => window.__words)); await button(page, "Continue").click(); await h1(page, "quick questions"); await button(page, "Make my three designs").click();
  const box = page.getByTestId("plan-limit"); await box.waitFor(); await page.waitForTimeout(300); ok("allowance used up half way: the window names the day it starts again and promises nothing is charged", /not covered by your monthly fee[\s\S]*January 9[\s\S]*Nothing is charged until you say yes/.test(await box.textContent())); if (shot) await page.screenshot({ path: `${shot}/allowance.jpg`, type: "jpeg" });
  await button(page, "Wait until").click(); ok("what is done stays, and there is a way to go on later", (await button(page, "Keep going").isVisible()) && (await page.locator("iframe").count()) === 1); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?stop=not_paid"); await h1(page, "Describe"); await page.locator("#website-words").fill(await page.evaluate(() => window.__words)); await button(page, "Continue").click(); await page.getByRole("alert").waitFor(); ok("before the first payment nothing starts, and the page says why", /first payment/.test(await page.getByRole("alert").textContent())); await ctx.close(); }
{ const { ctx, page } = await open(1280, "?off=1"); ok("switched off: the page says so", await page.getByTestId("designer-off").isVisible()); await ctx.close(); }
ok("no errors on the page", !errors.length, errors.slice(0, 4).join(" | "));
await browser.close(); console.log(failures ? `\n${failures} failed.` : "\nAll good."); process.exit(failures ? 1 : 0);

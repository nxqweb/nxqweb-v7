// Scratch look at /client/google and "Who to ask" on the Reviews page in a real browser: in-memory data and a pretend Google (scripts/manual/harness/google.html), no network.
// Start the app first (npx vite --port 5199), then: OUT=/tmp/shots node scripts/manual/google-page-e2e.mjs
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199"; const out = process.env.OUT || "";
if (out) fs.mkdirSync(out, { recursive: true });
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const browser = await chromium.launch(); const errors = [];
async function open(q, width = 1100) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}/scripts/manual/harness/google.html${q}`, { waitUntil: "networkidle" });
  return page;
}
const shot = async (page, name) => { if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

let page = await open("?gw=none");
ok("switched off: says so and shows no form", (await page.getByTestId("google-unavailable").count()) === 1 && (await page.getByTestId("facts-form").count()) === 0);

page = await open("");
ok("first visit is filled in with what we know", (await page.getByLabel("Business name, like on your sign").inputValue()) === "Maple Street Bikes" && (await page.getByTestId("facts-checks").count()) === 0);
ok("a Friday night past midnight shows as one line", (await page.getByLabel("Friday closes").inputValue()) === "02:00" && !(await page.getByRole("checkbox", { name: "Saturday" }).isChecked()));
await page.getByLabel("Website").fill("http://maplebikes.example"); await page.getByRole("button", { name: "Save my details" }).click();
ok("an http website is refused in plain words", /https:\/\//.test(await page.getByRole("alert").textContent()));
await page.getByLabel("Website").fill("https://maplebikes.example"); await page.getByRole("button", { name: "Save my details" }).click();
await page.getByTestId("facts-checks").waitFor();
ok("the late Friday is saved split at midnight", JSON.stringify(await page.evaluate(() => window.__saved.hours)) === JSON.stringify([{ weekday: 1, start: "09:00", end: "17:00" }, { weekday: 5, start: "18:00", end: "24:00" }, { weekday: 6, start: "00:00", end: "02:00" }]), JSON.stringify(await page.evaluate(() => window.__saved.hours)));
await page.getByRole("button", { name: "Copy opening hours" }).click();
ok("copy gives readable hours", /Monday: 9 AM to 5 PM/.test(await page.evaluate(() => navigator.clipboard.readText())));
ok("no connect card without its switch", (await page.getByTestId("google-connect").count()) === 0);

page = await open("?seed=1&google=1"); await page.getByTestId("google-connect-form").waitFor();
ok("offers in the description are flagged", /Take out/.test(await page.getByTestId("facts-checks").textContent()));
ok("connect needs the box ticked", await page.getByRole("button", { name: "Connect Google" }).isDisabled());
await shot(page, "google-page");

page = await open("?seed=1&google=returned"); await page.getByTestId("google-places").waitFor();
await page.getByRole("button", { name: /Maple Street Bikes, Austin/ }).click(); await page.getByTestId("google-compare").waitFor();
ok("after signing in the client picks the business and sees the differences", /old\.example/.test(await page.getByTestId("google-compare").textContent()) && /Phone number Same on Google/.test(await page.getByTestId("google-compare").textContent()));
await page.getByTestId("google-compare").getByRole("checkbox", { name: "Website" }).check(); await shot(page, "google-connected");
await page.getByRole("button", { name: "Send ticked details to Google" }).click(); await page.getByText("Sent. Google may take").waitFor();
ok("one ticked detail is sent, the others stay", (await page.getByTestId("google-compare").getByRole("checkbox", { name: "Website" }).count()) === 0 && (await page.getByTestId("google-compare").getByRole("checkbox", { name: "Opening hours" }).count()) === 1);
await page.getByRole("checkbox", { name: /Autopilot/ }).check(); await page.waitForTimeout(300);
await page.getByLabel("Phone number", { exact: true }).fill("(512) 555-0111"); await page.getByRole("button", { name: "Save my details" }).click(); await page.waitForTimeout(500);
await page.getByText("What happened").click();
ok("with autopilot on, saving a new phone number sends it", /by autopilot: phone number/.test(await page.getByTestId("google-connect").textContent()), await page.getByTestId("google-connect").textContent());
page.once("dialog", (d) => d.accept()); await page.getByRole("button", { name: "Disconnect Google" }).click(); await page.getByTestId("google-connect-form").waitFor();
ok("disconnecting goes back to the start", (await page.getByTestId("google-compare").count()) === 0);

page = await open("?asks=1"); await page.getByTestId("review-asks").waitFor(); await shot(page, "who-to-ask");
await page.getByRole("link", { name: "Text" }).first().evaluate((a) => a.addEventListener("click", (e) => e.preventDefault())); await page.getByRole("link", { name: "Text" }).first().click();
await page.getByRole("button", { name: "Yes, I sent it" }).click(); await page.waitForTimeout(200);
ok("after sending, the person moves to the done list", !/Ann Lee/.test(await page.locator(".review-ask-list").textContent()) && /Ann Lee/.test(await page.locator(".review-ask-recent").textContent()));

for (const q of ["?seed=1&google=connected", "?asks=1"]) { page = await open(q, 360); await page.waitForTimeout(400); ok(`fits a phone (${q})`, (await wide(page)) <= 0, String(await wide(page))); await shot(page, q.includes("asks") ? "who-to-ask-phone" : "google-phone"); }
ok("no errors in the browser", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll browser checks passed.");
process.exit(failures ? 1 : 0);

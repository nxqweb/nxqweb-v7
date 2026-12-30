// Look at "Tell us about your products" in a real browser: in-memory data and a pretend microphone (scripts/manual/harness/product-talk.html), no network.
// Start the app first (npx vite --port 5199), then: OUT=/tmp/shots node scripts/manual/product-talk-e2e.mjs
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
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage(); page.on("dialog", (d) => d.accept()); // making the drafts again asks first when one was changed
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${base}/scripts/manual/harness/product-talk.html${q}`, { waitUntil: "networkidle" });
  return page;
}
const shot = async (page, name) => { if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const say = (page, words, done = true) => page.evaluate(([w, d]) => window.__say(w, d), [words, done]);
const spoken = ["product one is a vanilla candle it's twenty dollars and I have fifteen of them", "it burns for about 40 hours and it's made of soy wax put it in the candles category", "product two is a lavender soap bar it costs six ninety nine", "product three is a wooden wick candle that smells like campfire small is 12 dollars medium is 18 dollars and large is 25 dollars I have 5 of each"];

let page = await open("");
ok("no microphone in this browser: no talk button, the keyboard's own microphone key is explained", (await page.getByRole("button", { name: "Start talking" }).count()) === 0 && /microphone key on your phone's keyboard/.test(await page.getByTestId("product-talk").textContent()));
ok("nothing to do yet: the button waits", await page.getByRole("button", { name: "Make my drafts" }).isDisabled());

page = await open("?mic=1");
await page.getByRole("button", { name: "Start talking" }).click();
await say(page, "product one is", false); await page.getByText("product one is", { exact: true }).waitFor();
await say(page, spoken[0]); await page.evaluate(() => window.__pause()); for (const words of spoken.slice(1)) await say(page, words);
await shot(page, "1-talking");
await page.getByRole("button", { name: "Stop talking" }).click();
ok("everything said is in the box, also after a pause", (await page.getByLabel("Everything you want to say").inputValue()) === spoken.join(" "));
await page.reload({ waitUntil: "networkidle" });
ok("a reload keeps the words", (await page.getByLabel("Everything you want to say").inputValue()) === spoken.join(" "));
await page.getByRole("button", { name: "Make my drafts" }).click();
const drafts = page.getByTestId("talk-draft");
ok("three drafts to check", (await drafts.count()) === 3 && (await drafts.nth(0).getByLabel("Name", { exact: true }).inputValue()) === "Vanilla candle" && (await drafts.nth(1).getByLabel("Price in dollars").inputValue()) === "6.99");
ok("it asks for the count it did not hear and warns about a name that exists", /did not hear how many/.test(await drafts.nth(1).textContent()) && /already have a product with this name/.test(await drafts.nth(1).textContent()));
ok("sizes became choices", (await drafts.nth(2).getByLabel("Choice 3 price").inputValue()) === "25");
await shot(page, "2-check-drafts");
await drafts.nth(1).getByLabel("How many you have").fill("30");
await drafts.nth(1).getByLabel("Price in dollars").fill("");
ok("a draft without a price is held back, the others can be saved", (await page.getByRole("button", { name: "Save the 2 that are ready" }).count()) === 1);
await page.getByRole("button", { name: "Save the 2 that are ready" }).click(); await page.getByTestId("talk-saved").waitFor();
ok("two saved, one still open, photos open for the first", (await drafts.count()) === 1 && (await page.evaluate(() => window.__saved.length)) === 2 && (await page.getByTestId("photos").count()) === 1);
await drafts.nth(0).getByLabel("Price in dollars").fill("7.5"); await page.getByRole("button", { name: "Save this draft" }).click(); await page.getByRole("heading", { name: "All saved" }).waitFor();
ok("the last one saves once, with the changed price and count", await page.evaluate(() => window.__saved.length === 3 && window.__saved[2].base_price === 7.5 && window.__saved[2].variants[0].inventory_quantity === 30));
ok("the box is empty again when all is saved", (await page.getByLabel("Everything you want to say").inputValue()) === "");
await shot(page, "3-add-photos");

page = await open("?limit=1"); await page.getByLabel("Everything you want to say").fill("Mug $5\nPlate $6\nBowl"); await page.getByRole("button", { name: "Make my drafts" }).click();
ok("a list with one price missing still splits, and asks for that price", (await page.getByTestId("talk-draft").count()) === 3 && /Still needs a price/.test(await page.getByTestId("talk-draft").nth(2).textContent()));
await page.getByLabel("Everything you want to say").fill("1. Mug $5\n2. Plate $6"); await page.getByRole("button", { name: "Make my drafts" }).click();
await page.getByTestId("talk-draft").nth(1).getByRole("button", { name: "Same product as above" }).click();
ok("a wrong split can be put back together", (await page.getByTestId("talk-draft").count()) === 1 && /more than one price/.test(await page.getByTestId("talk-draft").textContent()));
await page.getByRole("button", { name: "Make my drafts" }).click(); await page.getByRole("button", { name: "Save all 2 drafts" }).click(); await page.getByText("allows 1 new products a month").waitFor();
ok("at the plan's limit the rest stays on the screen", (await page.getByTestId("talk-draft").count()) === 1 && (await page.getByLabel("Everything you want to say").inputValue()) !== "");

const messy = "ok so the vanilla one is twenty bucks got fifteen, burns forty hours, and then there's a lavender soap";
page = await open("?smart=1", 360); await page.getByLabel("Everything you want to say").fill(messy); await page.getByRole("button", { name: "Make my drafts" }).click();
ok("smart sorter: the button says it is working and cannot be pressed twice", await page.getByRole("button", { name: "Sorting your words..." }).isDisabled());
await page.getByTestId("talk-draft").nth(1).waitFor(); await page.getByText("More details").first().click();
ok("smart sorter: messy talk becomes two drafts, made-up promises and prices are gone", (await page.getByTestId("talk-draft").count()) === 2 && (await page.getByTestId("talk-draft").nth(0).getByLabel("Price in dollars").inputValue()) === "20" && (await page.getByTestId("talk-draft").nth(1).getByLabel("Price in dollars").inputValue()) === "" && !(await page.locator("input, textarea").evaluateAll((list) => list.map((el) => el.value).join(" "))).includes("Organic"));
ok("smart sorter: says what is left, and that an AI service gets the words", /You have 3 smart sorts left this month/.test(await page.getByTestId("product-talk").textContent()) && /An AI service sorts your words/.test(await page.getByTestId("product-talk").textContent()));
ok("smart sorter: fits a phone", (await wide(page)) <= 0); await shot(page, "5-smart-phone");
page = await open("?smart=cap"); await page.getByLabel("Everything you want to say").fill(spoken.join(" ")); await page.getByRole("button", { name: "Make my drafts" }).click(); await page.getByTestId("talk-draft").nth(2).waitFor();
ok("month used up: the simple sorter still makes the three drafts and it says why", /used all your smart sorts for this month/.test(await page.getByTestId("product-talk").textContent())); await shot(page, "6-cap");

page = await open("?mic=1", 360); await page.getByLabel("Everything you want to say").fill(spoken.join(" ")); await page.getByRole("button", { name: "Make my drafts" }).click(); await page.getByText("More details").first().click();
ok("fits a phone", (await wide(page)) <= 0, String(await wide(page))); await shot(page, "4-phone");
const tiny = await page.locator(".product-talk button:visible, .product-talk input:visible, .product-talk summary:visible").evaluateAll((list) => list.filter((el) => el.getBoundingClientRect().height < 43.5 || el.getBoundingClientRect().width < 43.5).map((el) => `${el.tagName} ${el.textContent || el.getAttribute("aria-label")} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
ok("everything is big enough to tap", tiny.length === 0, tiny.slice(0, 5).join(" | "));
ok("no errors in the browser", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll browser checks passed.");
process.exit(failures ? 1 : 0);

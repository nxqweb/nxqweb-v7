// Browser check of "say or type what you're looking for" on a store, on computer and phone width, with a PRETEND backend and a PRETEND microphone.
// Run the app first (VITE_SUPABASE_URL=https://pretend.supabase.test VITE_SUPABASE_ANON_KEY=pretend npx vite --port 5199), then: node scripts/manual/store-search-e2e.mjs [folder for pictures]
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const out = process.argv[2] || "";
if (out) fs.mkdirSync(out, { recursive: true });
let failures = 0;
const ok = (name, good, extra = "") => { console.log(`${good ? "PASS" : "FAIL"}  ${name}${good ? "" : ` ${extra}`}`); if (!good) failures += 1; };

const shapes = {
  candle: (c) => `<rect x='130' y='150' width='140' height='170' rx='16' fill='${c}'/><rect x='196' y='118' width='8' height='34' fill='#4b3b2f'/><path d='M200 70c22 26 16 48 0 52c-16-4-22-26 0-52z' fill='#f2a33a'/>`,
  soap: (c) => `<rect x='90' y='160' width='220' height='120' rx='34' fill='${c}'/><rect x='120' y='185' width='160' height='70' rx='20' fill='#ffffff55'/>`,
  mug: (c) => `<rect x='110' y='120' width='150' height='170' rx='18' fill='${c}'/><path d='M260 155h26a30 30 0 0 1 0 90h-26' fill='none' stroke='${c}' stroke-width='22'/>`,
  gift: (c) => `<rect x='95' y='170' width='210' height='130' rx='8' fill='${c}'/><rect x='80' y='135' width='240' height='45' rx='8' fill='${c}'/><rect x='186' y='135' width='28' height='165' fill='#ffffffaa'/>`,
};
const picture = (kind, c) => `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><rect width='400' height='400' fill='#f3ece2'/>${shapes[kind](c)}</svg>`;
let n = 0;
const item = (name, category, kind, color, price, text) => { n += 1; return { id: `p${n}`, name, slug: `p-${n}`, short_description: text, description: text, base_price: price, compare_at_price: null, image_url: `https://img.example.test/${kind}-${color}.svg`, image_urls: [`https://img.example.test/${kind}-${color}.svg`], requires_shipping: true,
  category: { slug: category.toLowerCase().replace(" ", "-"), name: category, sort_order: 1 }, created_at: "2026-01-01T00:00:00Z", variants: [{ id: `v${n}`, title: "Default", price, available_quantity: 20, inventory_policy: "deny" }] }; };
const products = [
  item("Vanilla candle", "Candles", "candle", "e8c98f", 18, "Soy wax, 40 hour burn."), item("Lavender candle", "Candles", "candle", "a795c4", 24, "Helps you relax before bed."), item("Cedar candle", "Candles", "candle", "8a5a3c", 36, "Warm and woody."),
  item("Oat soap", "Soap", "soap", "d9c3a0", 7, "Gentle bar for dry skin."), item("Mint soap", "Soap", "soap", "9cc7a4", 7, "Cool and fresh."), item("Clay mug", "Mugs", "mug", "b9694a", 28, "Made by hand, 12 oz."),
  item("Blue mug", "Mugs", "mug", "46698c", 28, "Made by hand, 12 oz."), item("Cozy night set", "Gift sets", "gift", "8c3b4a", 65, "Candle, mug and soap."), item("Bath day set", "Gift sets", "gift", "5f7f8c", 28, "Three soaps and a candle."),
];
const logo = "/brand/pretend.svg";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

async function open(browser, options, { list = products, branded = false, talk = "words", header = "" } = {}) {
  const context = await browser.newContext({ ...options, reducedMotion: "reduce" });
  await context.addInitScript((mode) => {
    class Pretend { start() { window.__speech = this; this.words = mode; } stop() { this.onend?.(); } abort() { this.onend?.(); } }
    if (mode === "none") { delete window.webkitSpeechRecognition; delete window.SpeechRecognition; } else { window.SpeechRecognition = Pretend; window.webkitSpeechRecognition = Pretend; }
  }, talk);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const seen = { requests: 0, errors: [] };
  page.on("pageerror", (error) => seen.errors.push(String(error)));
  if (header) await page.route(`${base}/store/**`, async (route) => { const answer = await route.fetch(); await route.fulfill({ response: answer, headers: { ...answer.headers(), "permissions-policy": header } }); });
  await page.route("https://img.example.test/**", (route) => { const [, kind, color] = /\/([a-z]+)-([0-9a-f]+)\.svg/.exec(route.request().url()); return route.fulfill({ contentType: "image/svg+xml", headers: cors, body: picture(kind, `#${color}`) }); });
  await page.route(`${base}${logo}`, (route) => route.fulfill({ contentType: "image/svg+xml", body: picture("gift", "#3f6b8c") }));
  await page.route("https://pretend.supabase.test/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    seen.requests += 1;
    const name = /\/rpc\/([a-z_]+)/.exec(route.request().url())?.[1] || "";
    const body = name === "get_public_stripe_ready_commerce_storefront" ? { store: { name: "Maple & Wick", slug: "maple", currency: "USD" }, products: list } : name === "get_public_store_look" && branded ? { bg: "#f7f8fb", ink: "#1d2f4f", muted: "#4f5b73", accent: "#3f6b8c", accent_dark: "#2c4d66", heading_font: "serif", logo } : null;
    return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  });
  await page.goto(`${base}/store/maple`, { waitUntil: "networkidle" });
  return { page, seen, context };
}
const names = (page) => page.locator("[data-testid=store-product-card] h2").allInnerTexts();
const box = (page) => page.getByLabel("Search products").first();
const hear = (page, text) => page.evaluate((words) => { window.__speech.onresult({ results: [[{ transcript: words }]] }); }, text);
const shot = async (page, name) => { if (!out) return; await page.evaluate(() => (document.querySelector("[data-testid=store-filters]") || document.querySelector(".store-find")).scrollIntoView({ block: "start" })); await page.screenshot({ path: `${out}/${name}.png` }); };
const fits = (page) => page.evaluate(() => [document.documentElement, document.querySelector("main")].every((el) => el.scrollWidth <= window.innerWidth + 1));

const browser = await chromium.launch();
const computer = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 };
await Promise.all([
  (async () => {
    const { page, seen } = await open(browser, computer);
    const before = seen.requests;
    await box(page).fill("vanila candel");
    ok("a typo still finds the candle, and says it is a close match", (await names(page))[0] === "Vanilla candle" && (await page.getByTestId("store-close-title").innerText()).includes("Close matches for"));
    await box(page).fill("candle under $30");
    const found = await names(page);
    ok("a price in the sentence limits the list and is repeated back", !found.includes("Cedar candle") && found[0] === "Vanilla candle" && (await page.locator(".store-result-row p").innerText()).includes("up to $30"), found.join());
    await box(page).fill("candle under 5");
    ok("nothing at that price: the nearest are shown and it says so", (await page.getByTestId("store-close-title").innerText()).startsWith("Nothing up to $5") && (await names(page))[0] === "Vanilla candle");
    await box(page).fill("present for my mom");
    await shot(page, "1-close-matches-computer");
    ok("similar words find the gift sets", (await names(page)).slice(0, 2).every((name) => name.includes("set")));
    ok("the menu says Best match while searching", (await page.getByLabel("Sort by").locator("option").first().innerText()) === "Best match");
    ok("searching asked the server nothing", before > 0 && seen.requests === before, `${before} then ${seen.requests}`);
    await page.waitForURL(/present/); // the address follows a moment later, so typing fast does not flood it
    await page.reload({ waitUntil: "networkidle" });
    ok("a search survives a reload", (await box(page).inputValue()) === "present for my mom" && (await names(page)).length === 2);
    await page.locator(".store-category-chips .store-chip", { hasText: "Soap" }).click();
    await page.getByRole("button", { name: /Look in the whole store/ }).click();
    ok("a category that hides everything can be lifted without losing the words", (await names(page)).length === 2 && (await box(page).inputValue()) === "present for my mom");
    await box(page).fill("chainsaw");
    ok("nonsense still ends in a clear empty page", await page.getByTestId("store-search-empty").isVisible());
    await page.getByRole("button", { name: "Show all products" }).click();
    ok("and one tap brings everything back", (await names(page)).length === products.length);
    ok("no page errors on a computer", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
  (async () => {
    const { page, seen } = await open(browser, { ...devices["iPhone 13"], defaultBrowserType: undefined });
    await page.getByRole("button", { name: "Say what you're looking for" }).click();
    ok("talking: the box shows it is listening", (await page.locator(".store-find-note").innerText()).startsWith("Listening") && await page.getByRole("button", { name: "Stop listening" }).isVisible());
    await shot(page, "2-listening-phone");
    await hear(page, "something relaxing");
    ok("words appear while talking", (await box(page).inputValue()) === "something relaxing");
    await hear(page, "something relaxing for bedtime under $30");
    await page.getByRole("button", { name: "Stop listening" }).click();
    ok("the spoken sentence finds the right candle first", (await names(page))[0] === "Lavender candle", (await names(page)).join());
    await shot(page, "3-spoken-search-phone");
    await page.getByRole("button", { name: "Say what you're looking for" }).click();
    await page.evaluate(() => { window.__speech.onerror({ error: "not-allowed" }); window.__speech.onend(); });
    ok("a blocked microphone is explained, and typing still works", (await page.locator(".store-find-note").innerText()).includes("type instead"));
    const talk = await page.locator(".store-talk").boundingBox();
    ok("the talk button is big enough to tap", talk.width >= 40 && talk.height >= 40);
    ok("nothing is wider than the phone", await fits(page));
    ok("no page errors on a phone", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
  (async () => {
    const { page } = await open(browser, computer, { talk: "none" });
    ok("a browser that cannot listen shows no talk button", (await page.locator(".store-talk").count()) === 0 && await box(page).isVisible());
  })(),
  (async () => {
    const { page } = await open(browser, computer, { header: "microphone=()" });
    ok("a site that switches the microphone off shows no talk button", (await page.locator(".store-talk").count()) === 0);
    const allowed = await open(browser, computer, { header: "microphone=(self)" });
    ok("and shows it once the site allows its own pages", (await allowed.page.locator(".store-talk").count()) === 1);
  })(),
  (async () => {
    const { page, seen } = await open(browser, computer, { branded: true });
    await page.getByRole("button", { name: "Search products" }).click();
    ok("a store with a logo: the icon jumps to the one search box", (await page.getByRole("searchbox").count()) === 1 && await page.evaluate(() => document.activeElement?.id === "store-find") && await page.evaluate(() => document.activeElement.getBoundingClientRect().top >= document.querySelector(".store-header").getBoundingClientRect().bottom));
    await page.keyboard.type("kandle");
    ok("and it finds close matches", (await names(page)).length >= 3);
    await shot(page, "4-logo-store-computer");
    const few = await open(browser, { ...devices["iPhone 13"], defaultBrowserType: undefined }, { branded: true, list: products.slice(0, 3) });
    await few.page.getByRole("button", { name: "Search products" }).click();
    await few.page.keyboard.type("lavander");
    ok("a small store with a logo opens the box under the header", (await names(few.page)).join() === "Lavender candle" && await fits(few.page));
    await few.page.keyboard.press("Enter");
    await few.page.waitForTimeout(300);
    ok("Enter brings the results into view", await few.page.evaluate(() => { const top = document.querySelector("[data-testid=store-close-title]").getBoundingClientRect().top; return top >= 0 && top < window.innerHeight / 2; }));
    await few.page.evaluate(() => window.scrollTo(0, 0));
    if (out) await few.page.screenshot({ path: `${out}/5-small-logo-store-phone.png` });
    ok("no page errors on logo stores", seen.errors.length + few.seen.errors.length === 0, [...seen.errors, ...few.seen.errors].join(" | "));
  })(),
]);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll browser checks passed.");
process.exit(failures ? 1 : 0);

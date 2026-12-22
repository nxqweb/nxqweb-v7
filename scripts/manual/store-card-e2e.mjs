// Browser check of the store's filters and card checkout, on computer and phone width, against a PRETEND backend and a PRETEND Stripe page.
// Run the app first (VITE_SUPABASE_URL=https://pretend.supabase.test VITE_SUPABASE_ANON_KEY=pretend npx vite --port 5199), then: node scripts/manual/store-card-e2e.mjs [folder for pictures]
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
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
const cat = { candles: { slug: "candles", name: "Candles", sort_order: 1 }, soap: { slug: "soap", name: "Soap", sort_order: 2 }, mugs: { slug: "mugs", name: "Mugs", sort_order: 3 }, gifts: { slug: "gifts", name: "Gift sets", sort_order: 4 } };
let n = 0;
const item = (name, category, kind, color, price, extra = {}) => { n += 1; const id = `p${n}`; return { id, name, slug: name.toLowerCase().replace(/[^a-z]+/g, "-"), short_description: extra.text || "", description: extra.text || "", base_price: price, compare_at_price: extra.was ?? null,
  image_url: `https://img.example.test/${kind}-${color}.svg`, image_urls: [`https://img.example.test/${kind}-${color}.svg`], requires_shipping: true, category: cat[category], created_at: `2026-0${(n % 9) + 1}-01T00:00:00Z`,
  variants: [{ id: `v${n}`, title: "Default", price, available_quantity: extra.stock ?? 20, inventory_policy: "deny" }] }; };
const products = [
  item("Vanilla candle", "candles", "candle", "e8c98f", 18, { was: 24, text: "Soy wax, 40 hour burn." }), item("Cedar candle", "candles", "candle", "8a5a3c", 20, { text: "Warm and woody." }), item("Sea salt candle", "candles", "candle", "8fb7c4", 20, { stock: 3, text: "Fresh and light." }),
  item("Oat soap", "soap", "soap", "d9c3a0", 7, { text: "Gentle bar for dry skin." }), item("Mint soap", "soap", "soap", "9cc7a4", 7, { text: "Cool and fresh." }), item("Charcoal soap", "soap", "soap", "55565a", 9, { was: 12, text: "Deep clean." }),
  item("Clay mug", "mugs", "mug", "b9694a", 28, { text: "Made by hand, 12 oz." }), item("Speckled mug", "mugs", "mug", "cfc6b8", 32, { stock: 0, text: "Made by hand, 14 oz." }), item("Blue mug", "mugs", "mug", "46698c", 28, { text: "Made by hand, 12 oz." }),
  item("Cozy night set", "gifts", "gift", "8c3b4a", 65, { was: 75, text: "Candle, mug and soap." }), item("Bath day set", "gifts", "gift", "5f7f8c", 48, { text: "Three soaps and a candle." }), item("Thank you set", "gifts", "gift", "c98a3c", 55, { text: "Two candles and a card." }),
];
const store = { store: { name: "Maple & Wick", slug: "maple", currency: "USD", card_checkout: "live", venmo_url: "https://venmo.com/u/example" }, products };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });

async function openStore(browser, options, rpc = {}) {
  const context = await browser.newContext({ ...options, reducedMotion: "reduce" });
  const page = await context.newPage();
  const seen = { calls: [], errors: [], state: "open", start: null };
  page.on("pageerror", (error) => seen.errors.push(String(error)));
  await page.route("https://img.example.test/**", (route) => { const [, kind, color] = /\/([a-z]+)-([0-9a-f]+)\.svg/.exec(route.request().url()); return route.fulfill({ contentType: "image/svg+xml", body: picture(kind, `#${color}`) }); });
  await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Pretend Stripe</title><h1>Pretend Stripe page</h1>" }));
  await page.route("**/auth/v1/**", (route) => json(route, {}));
  await page.route("**/rest/v1/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const name = /\/rpc\/([a-z_]+)/.exec(route.request().url())?.[1] || "";
    if (rpc[name]) return json(route, rpc[name](JSON.parse(route.request().postData() || "{}")));
    return json(route, name === "get_public_stripe_ready_commerce_storefront" ? store : name === "get_public_store_shipping" ? { mode: "flat", flat_fee: 5, free_over: 75, pickup_allowed: true } : null);
  });
  await page.route("**/functions/v1/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(route.request().postData() || "{}");
    seen.calls.push(body);
    if (body.action === "start") { if (seen.start) return json(route, seen.start); return json(route, { ok: true, state: "pay", url: "https://checkout.stripe.com/c/pay/cs_live_pretend1", session_id: "cs_live_pretend1", order_number: "MW-7F3A21" }); }
    if (body.action === "leave" && seen.state === "open") seen.state = "closed";
    return json(route, { ok: true, state: seen.state, order_number: "MW-7F3A21", total: 61, currency: "USD", test: false });
  });
  return { page, seen, context };
}
const shot = (page, name) => (out ? page.screenshot({ path: `${out}/${name}.png` }) : null);
const cards = (page) => page.locator("[data-testid=store-product-card]").count();

const browser = await chromium.launch();
await Promise.all([
  // ------------------------------------------------------------------ computer
  (async () => {
    const { page, seen } = await openStore(browser, { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
    await page.goto(`${base}/store/maple`, { waitUntil: "networkidle" });
    ok("all products show, with category buttons and filters", (await cards(page)) === 12 && (await page.locator(".store-category-chips .store-chip").count()) === 5);
    await page.locator("[data-testid=store-filters]").scrollIntoViewIfNeeded(); await page.evaluate(() => document.querySelector("[data-testid=store-filters]").scrollIntoView({ block: "start" }));
    await shot(page, "1-store-computer");
    await page.getByRole("button", { name: /^Candles/ }).click();
    await page.getByRole("button", { name: "On sale" }).click();
    ok("filters combine and are kept in the address", (await cards(page)) === 1 && page.url().includes("category=candles") && page.url().includes("sale=1"));
    await page.reload({ waitUntil: "networkidle" });
    ok("a filtered page survives a reload", (await cards(page)) === 1);
    await page.getByRole("button", { name: "Clear all" }).click();
    await page.getByLabel("Sort by").selectOption("price-low");
    ok("sorting puts the cheapest first", (await page.locator("[data-testid=store-product-card]").first().innerText()).includes("$7"));
    await page.getByLabel("Search products").fill("clay");
    ok("search narrows the list", (await cards(page)) === 1);
    await page.getByLabel("Search products").fill("");
    await page.getByRole("button", { name: "Clay mug", exact: true }).click();
    await page.waitForSelector("dialog[open]");
    await page.getByRole("button", { name: "More", exact: true }).click();
    ok("the detail view suggests other products", (await page.locator("[data-testid=store-related] button").count()) === 3);
    await shot(page, "2-product-computer");
    await page.locator("dialog[open]").getByRole("button", { name: /Add/ }).last().click();
    ok("two were added at once", (await page.locator(".store-cart-line .store-qty").innerText()).includes("2"));
    await page.getByRole("button", { name: /Pay \$61\.00 by card/ }).click();
    ok("missing details stop the payment", (await page.locator(".store-field-error").count()) === 3 && seen.calls.length === 0);
    await page.getByLabel(/^Name/).fill("Sam Shopper"); await page.getByLabel(/^Email/).fill("sam@example.com"); await page.getByLabel(/^Shipping address/).fill("1 Main St, Springfield");
    await page.evaluate(() => document.querySelector("form").scrollIntoView({ block: "center" }));
    await shot(page, "3-pay-by-card-computer");
    seen.start = { ok: false, reason: "order_refused", message: "Clay mug does not have enough available stock.", retry: false };
    await page.getByRole("button", { name: /by card/ }).click();
    await page.waitForSelector(".auth-error");
    ok("a refusal is shown and the button works again", (await page.locator(".auth-error").first().innerText()).includes("enough available stock") && await page.getByRole("button", { name: /by card/ }).isEnabled());
    seen.start = null;
    await page.getByRole("button", { name: /by card/ }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const sent = seen.calls.filter((c) => c.action === "start").at(-1);
    ok("only ids and amounts of items are sent, never a price", JSON.stringify(sent.items) === '[{"variant_id":"v7","quantity":2}]' && !/price|total/.test(JSON.stringify(sent)) && sent.customer.idempotency_key.length >= 12);
    await page.goBack({ waitUntil: "networkidle" });
    await page.waitForSelector("[data-testid=card-left]");
    ok("the back button: the payment page is closed, the cart is still there, and it says the card was not charged", seen.calls.at(-1).action === "leave" && (await page.locator(".store-cart-line").count()) === 1 && (await page.locator("[data-testid=card-left]").innerText()).includes("not charged"));
    // details are typed again after a full page load
    if (!(await page.getByLabel(/^Name/).inputValue())) { await page.getByLabel(/^Name/).fill("Sam Shopper"); await page.getByLabel(/^Email/).fill("sam@example.com"); await page.getByLabel(/^Shipping address/).fill("1 Main St, Springfield"); }
    seen.state = "open";
    await page.getByRole("button", { name: /by card/ }).click();
    await page.waitForURL("https://checkout.stripe.com/**");
    const keys = seen.calls.filter((c) => c.action === "start").map((c) => c.customer.idempotency_key);
    ok("the next try is a new checkout", keys.at(-1) !== keys.at(-2));
    seen.state = "paid";
    await page.goto(`${base}/store/maple?card=done&session=cs_live_pretend1`, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-testid=card-paid]");
    ok("after paying: thank you, order number, empty cart, clean address", (await page.locator("[data-testid=card-paid]").innerText()).includes("MW-7F3A21") && (await page.locator(".store-cart-line").count()) === 0 && !page.url().includes("card="));
    await shot(page, "4-thank-you-computer");
    await page.reload({ waitUntil: "networkidle" });
    ok("a reload does not bring the old cart or message back", (await page.locator(".store-cart-line").count()) === 0 && (await page.locator("[data-testid=card-paid]").count()) === 0);
    ok("no page errors on a computer", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
  // ------------------------------------------------------------------ phone
  (async () => {
    const { page, seen } = await openStore(browser, { ...require("playwright").devices["iPhone 13"], defaultBrowserType: undefined });
    await page.goto(`${base}/store/maple`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("[data-testid=store-filters]").scrollIntoView({ block: "start" }));
    ok("on a phone the filters fold behind one button", !(await page.locator("#store-filter-panel").isVisible()));
    await page.getByRole("button", { name: /^Filters/ }).click();
    ok("and open when tapped", await page.locator("#store-filter-panel").isVisible());
    await shot(page, "5-store-phone");
    ok("nothing is wider than the phone", await page.evaluate(() => [document.documentElement, document.querySelector("main")].every((el) => el.scrollWidth <= window.innerWidth + 1)));
    await page.locator("[data-testid=store-product-card]").first().getByRole("button", { name: "Add to cart" }).click();
    await page.evaluate(() => document.querySelector("form button[type=submit]").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(3700);
    await shot(page, "6-pay-by-card-phone");
    ok("nothing is wider than the phone at checkout", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    ok("no page errors on a phone", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
]);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll browser checks passed.");
process.exit(failures ? 1 : 0);

// Real-browser check: a client's website with their store at /shop and their booking page at /book, all on the client's own address. Two small servers stand in for the client's website (the real
// template, with the menu links and forwarding rules the builder writes) and for our app (the real build with the real edge function). Every database question is answered here; nothing external is contacted.
// Run: node scripts/manual/site-parts-e2e.mjs   (SHOT=dir saves pictures; DIST=dir reuses a finished build; ONLY=ticket runs only the checks that mention it)
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import publicWords from "../../netlify/edge-functions/public-words.ts";
import { addPartLinks, chooseParts, partsJson, rulesText } from "../../supabase/functions/_shared/site-parts.mjs";
import { brandPaletteCss, designConfig } from "../../supabase/functions/_shared/design-mixer.mjs";
import { startCardOrder } from "../../supabase/functions/_shared/store-card/core.ts";
import { applyStaticOptions } from "../../supabase/functions/_shared/site-options.mjs";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");

let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : ` - ${detail}`}`); if (!pass) failures += 1; };
const settings = { VITE_SUPABASE_URL: "https://pretend.supabase.co", VITE_SUPABASE_ANON_KEY: "pretend-public-key" };
const dist = process.env.DIST || fs.mkdtempSync(path.join(os.tmpdir(), "site-parts-"));
if (!fs.existsSync(path.join(dist, "index.html"))) {
  const built = spawnSync(path.resolve("node_modules/.bin/vite"), ["build", "--outDir", dist, "--emptyOutDir"], { encoding: "utf8", env: { ...process.env, ...settings } });
  if (built.status) { console.log(built.stderr); process.exit(1); }
}

// ---- made-up business
const variant = { id: "v1", title: "Standard", price: 24, available_quantity: 5, inventory_policy: "deny" };
const answers = {
  get_public_stripe_ready_commerce_storefront: { store: { name: "Maple & Moss", slug: "maple-moss", currency: "USD", venmo_enabled: true, paypal_enabled: true, card_checkout: "live" }, products: [{ id: "p1", name: "Speckled mug", slug: "speckled-mug", description: "Thrown by hand, holds a big coffee.", base_price: 24, image_urls: [], variants: [variant] }, { id: "p2", name: "Small bowl", slug: "small-bowl", description: "For olives and rings.", base_price: 18, image_urls: [], variants: [{ ...variant, id: "v2", price: 18 }] }] },
  get_public_store_profile: { about: "Small batches from a small studio.", contact_email: "hello@example.com", contact_phone: "555 010 2020", social_url: "" },
  get_public_store_accounts_status: { accounts_enabled: true },
  get_public_booking_page: { display_name: "Maple & Moss", intro: "Come and throw a pot.", timezone: "America/Los_Angeles", minimum_lead_minutes: 60, maximum_advance_days: 30, cancellation_policy: "Tell us a day before.", services: [{ service_key: "wheel", name: "Wheel class", duration_minutes: 90 }, { service_key: "glaze", name: "Glaze night", duration_minutes: 60 }], hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "09:00", end: "17:00" })) },
};
globalThis.Netlify = { env: { get: (name) => settings[name] } };
globalThis.fetch = async (url) => Response.json(answers[String(url).split("/rpc/")[1]] ?? null);

const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const appPolicy = /Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync("netlify.toml", "utf8"))[1].replace("; upgrade-insecure-requests", "");
const sitePolicy = /Content-Security-Policy: (.+)/.exec(fs.readFileSync("templates/business-v2/_headers", "utf8"))[1].replace("; upgrade-insecure-requests", "");
const app = "https://app.example.com";
const listen = (handler) => new Promise((resolve) => { const server = http.createServer((request, response) => handler(request, response).catch((error) => { response.writeHead(500); response.end(String(error)); })); server.listen(0, "127.0.0.1", () => resolve(server)); });
const send = async (response, answer) => { response.writeHead(answer.status, Object.fromEntries(answer.headers)); response.end(Buffer.from(await answer.arrayBuffer())); };

async function fromApp(address) {
  const url = new URL(address, app);
  const found = [url.pathname, "/index.html"].map((name) => path.join(dist, path.normalize(name))).find((name) => fs.existsSync(name) && fs.statSync(name).isFile());
  const plain = async () => new Response(fs.readFileSync(found), { headers: { "content-type": types[path.extname(found)] || "application/octet-stream", "content-security-policy": appPolicy } });
  return /^\/(store|book)\//.test(url.pathname) ? publicWords(new Request(url), { next: plain }) : plain();
}

const parts = chooseParts({ storefront: { store_slug: "maple-moss", status: "active" }, booking: { public_slug: "maple-moss", public_enabled: true, status: "ready" }, app });
// The way Netlify reads "_redirects": first match wins, a file of the site itself comes before any rule.
const forward = (rules, pathname) => {
  for (const [from, to] of rules.trim().split("\n").slice(1).map((line) => line.split(" "))) {
    if (from.endsWith("/*") ? pathname.startsWith(from.slice(0, -1)) : pathname.replace(/\/$/, "") === from) return to.replace(":splat", pathname.slice(from.length - 1));
  }
  return null;
};
async function website({ template = "business-v2", options, listed = true, show = parts }) {
  const root = `templates/${template}`;
  const onePage = template === "business-v1";
  const rules = rulesText(show, { listed });
  const extra = { "/site-parts.json": partsJson(show, { name: "Maple & Moss", brandLogo: null, pageIds: onePage ? null : ["home", "services", "about", "contact"], options, listed }) };
  const config = fs.readFileSync(`${root}/site.config.js`, "utf8");
  return listen(async (request, response) => {
    const { pathname } = new URL(request.url, "http://site");
    const name = pathname === "/" ? "/index.html" : pathname;
    const headers = (file) => ({ "content-type": types[path.extname(file)] || "application/octet-stream", "content-security-policy": sitePolicy });
    if (extra[name]) return send(response, new Response(extra[name], { headers: headers(name) }));
    const file = [name, `${name}.html`].map((item) => path.join(root, path.normalize(item))).find((item) => fs.existsSync(item) && fs.statSync(item).isFile());
    if (file) {
      let body = fs.readFileSync(file);
      if (file.endsWith(".html")) body = addPartLinks(applyStaticOptions(body.toString(), options), show, { onePage }).html.replace("</head>", `<style>${brandPaletteCss(options.design?.brand_color)}</style></head>`);
      if (file.endsWith("site.config.js")) body = config.replaceAll("Your Business", "Maple & Moss").replace('id: "about", enabled: false', 'id: "about", enabled: true').replace("export const siteConfig = {", `export const siteConfig = { design: ${JSON.stringify({ themeKey: options.theme_key, colorMode: options.color_mode, ...designConfig(options.design) })},`);
      return send(response, new Response(body, { headers: headers(file) }));
    }
    const to = rules && forward(rules, pathname);
    if (to) return send(response, await fromApp(to));
    return send(response, new Response(fs.readFileSync(`${root}/404.html`), { status: 404, headers: headers("404.html") }));
  });
}

const looks = {
  light: { theme_key: "warm_earth", color_mode: "light", site_style: "modern", design: { fonts: "crafted", corners: "round", opening: "split", services: "cards" } },
  dark: { theme_key: "forest_emerald", color_mode: "dark", site_style: "modern", design: { fonts: "sharp", corners: "sharp", opening: "centered", services: "list" } },
};
const [light, dark, one, quiet, plain, own] = await Promise.all([website({ options: looks.light }), website({ options: looks.dark }), website({ template: "business-v1", options: looks.dark }), website({ options: looks.light, listed: false }),
  website({ options: looks.light, show: chooseParts({ app }) }), listen(async (request, response) => send(response, await fromApp(request.url)))]);
const base = (server) => `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const flat = (text) => text.replace(/\s+/g, " ").trim();
const wide = { width: 1280, height: 900 }, phone = { width: 390, height: 844 };

async function visit(server, address, viewport, work, { javaScriptEnabled = true } = {}) {
  if (process.env.ONLY && !work.toString().includes(process.env.ONLY)) return;
  const context = await browser.newContext({ javaScriptEnabled, viewport, reducedMotion: "reduce", deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [], asked = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (/Content Security Policy|Refused/i.test(message.text())) errors.push(message.text()); });
  page.on("request", (request) => { const url = new URL(request.url()); if (url.protocol.startsWith("http")) asked.push(url); });
  await page.route(/^https:/, (route) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,content-profile,accept-profile,x-supabase-api-version" }, body: JSON.stringify(answers[route.request().url().split("/rpc/")[1]] ?? null) }));
  await page.goto(base(server) + address);
  try { await work(page, { errors, asked }); } catch (error) { if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, "failed.png") }).catch(() => {}); ok(`${address} at ${viewport.width} wide`, false, error.message.split("\n").slice(0, 3).join(" ")); }
  await context.close();
}
const shot = (page, name) => (process.env.SHOT ? page.screenshot({ path: path.join(process.env.SHOT, `${name}.png`), fullPage: true }) : null);
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const seen = (page, text) => page.getByText(text, { exact: true }).first().waitFor({ timeout: 10_000 });

// Every visible text of the shop or booking page against the color behind it (4.5, or 3 for large text), measured in the page itself.
const faint = (page) => page.evaluate(() => {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const read = (color) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
  const over = (top, under) => top.slice(0, 3).map((v, i) => v * (top[3] / 255) + under[i] * (1 - top[3] / 255));
  const light = (rgb) => { const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  const backs = (element) => {
    const layers = [];
    for (let at = element; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      const colors = style.backgroundImage.includes("gradient") ? style.backgroundImage.match(/(?:rgba?|color)\([^)]*\)|#[0-9a-f]{3,8}/gi) ?? [] : [];
      layers.push(colors.length ? colors.map(read) : [read(style.backgroundColor)]);
      if (layers.at(-1).every((color) => color[3] === 255)) break;
    }
    return layers.reverse().reduce((under, layer) => layer.flatMap((color) => under.map((base) => over(color, base))), [[255, 255, 255]]);
  };
  const bad = [];
  for (const element of document.querySelectorAll("#root *")) {
    const own = [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    if (!own || box.width < 2 || box.height < 2 || style.visibility === "hidden" || element.closest("[aria-hidden=true], option, :disabled")) continue;
    const size = parseFloat(style.fontSize), need = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    const worst = Math.min(...backs(element).map((back) => ratio(over(read(style.color), back), back)));
    if (worst < need) bad.push(`"${element.textContent.trim().slice(0, 30)}" ${worst.toFixed(1)}`);
  }
  return bad;
});

const jobs = [];
for (const [lookName, server] of [["light", light], ["dark", dark]]) for (const [size, viewport] of [["computer", wide], ["phone", phone]]) {
  const label = `${lookName} website, ${size}`;
  jobs.push(visit(server, "/", viewport, async (page, { errors, asked }) => {
    await page.waitForTimeout(400);
    await shot(page, `${lookName}-${size}-1-home`);
    ok(`${label}: Shop and Book are in the website's menu`, await page.locator('#site-nav a[href="/shop"]').isVisible() && await page.locator('#site-nav a[href="/book"]').isVisible() && await fits(page));
    await page.locator('#site-nav a[href="/shop"]').click();
    await seen(page, "Speckled mug");
    await shot(page, `${lookName}-${size}-2-shop`);
    const home = base(server);
    ok(`${label}: the shop opens on the website's own address, titled with the shop's name`, page.url() === `${home}/shop` && /Maple & Moss/.test(await page.title()), `${page.url()} ${await page.title()}`);
    const menu = (await page.locator(".site-bar nav a").allInnerTexts()).map(flat);
    ok(`${label}: the same menu stands above the shop, with Shop marked`, menu.join() === "Home,Services,About,Shop,Book,Contact" && (await page.locator('.site-bar [aria-current="page"]').innerText()) === "Shop", menu.join());
    ok(`${label}: the shop fits the screen and every text is readable`, await fits(page) && !(await faint(page)).length, (await faint(page)).slice(0, 6).join(" | "));
    const paint = await page.evaluate(() => { const at = (selector) => getComputedStyle(document.querySelector(selector)); return { mode: at(".website-around").colorScheme, font: at(".store-theme h1").fontFamily }; });
    ok(`${label}: the shop wears the website's light or dark and lettering`, paint.mode === lookName && paint.font.includes(lookName === "light" ? "Fraunces" : "Grotesk"), JSON.stringify(paint));
    await page.getByRole("button", { name: /add to cart/i }).first().click();
    await page.getByRole("button", { name: /check ?out/i }).first().click();
    await page.getByRole("heading", { name: /checkout/i }).first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    await shot(page, `${lookName}-${size}-3-checkout`);
    ok(`${label}: checkout stays on the website and reads well`, page.url() === `${home}/shop/checkout` && await fits(page) && !(await faint(page)).length, `${page.url()} ${(await faint(page)).slice(0, 6).join(" | ")}`);
    await page.reload();
    await page.getByRole("heading", { name: /checkout/i }).first().waitFor({ timeout: 8000 });
    ok(`${label}: after a reload the cart is still there`, (await page.locator("#root").textContent()).includes("Speckled mug")); // on a phone the summary is folded
    ok(`${label}: checkout is kept out of search`, (await page.locator('meta[name="robots"]').getAttribute("content")) === "noindex");
    await page.goBack(); await seen(page, "Small bowl");
    ok(`${label}: the back button leads to the shop`, page.url().startsWith(`${home}/shop`) && !page.url().includes("checkout"));
    await page.locator('.site-bar a[href="/book"]').click();
    await seen(page, "Wheel class");
    await shot(page, `${lookName}-${size}-4-book`);
    ok(`${label}: booking opens on the website's own address in the same look`, page.url() === `${home}/book` && (await page.locator('.site-bar [aria-current="page"]').innerText()) === "Book" && await fits(page) && !(await faint(page)).length, (await faint(page)).slice(0, 6).join(" | "));
    await page.locator(".site-brand").click(); await page.locator("#hero-headline").waitFor();
    ok(`${label}: the name leads back to the home page`, new URL(page.url()).pathname === "/");
    ok(`${label}: no script errors, and the browser talks only to the website and the database`, !errors.length && asked.every((url) => url.origin === home || url.hostname === "pretend.supabase.co"), JSON.stringify([errors.slice(0, 3), [...new Set(asked.map((url) => url.origin))]]));
  }));
}
// Paying by card from the client's website. The browser talks to the REAL checkout steps (core.ts) with a pretend database and a pretend Stripe page. The website's address on file is
// https://maple.example.com; the small server here plays that address, so its own address is swapped for it on the way in and back again on the way out.
const onFile = "https://maple.example.com";
async function pretendCard(page, server) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  const card = { state: "open", origins: [], actions: [], back: "" };
  const order = (extra) => ({ payment_id: "11111111-1111-4111-8111-111111111111", order_id: "22222222-2222-4222-8222-222222222222", order_number: "MM-1", account_id: "acct_1Pretend000000001", livemode: false, status: "creating", session_id: null, amount_minor: 2400, currency: "USD", expires_at: Math.floor(Date.now() / 1000) + 2700, email: "sam@example.com", store_slug: "maple-moss", replay: false, shipping_minor: 0, lines: [{ name: "Speckled mug", unit_minor: 2400, quantity: 1 }], total: 24, ...extra });
  const deps = {
    websites: async (slug) => (slug === "maple-moss" ? [onFile] : []), createOrder: async () => ({ ok: true, order: order({}) }), sessionOpened: async () => true, closed: async () => ({ ok: true }), nowSeconds: () => Math.floor(Date.now() / 1000),
    send: async (request) => {
      const form = new URLSearchParams(request.body);
      card.done = form.get("success_url"); card.left = form.get("cancel_url");
      return { status: 200, text: JSON.stringify({ id: "cs_test_Pretend1", object: "checkout.session", mode: "payment", livemode: false, status: "open", payment_status: "unpaid", amount_total: 2400, currency: "usd", client_reference_id: form.get("client_reference_id"), payment_intent: null, url: "https://checkout.stripe.com/c/pay/cs_test_Pretend1" }) };
    },
  };
  await page.route("**/functions/v1/store-card-checkout", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(route.request().postData() || "{}"), origin = (await route.request().allHeaders()).origin ?? "";
    card.actions.push(body.action); card.origins.push(origin); if (body.customer) card.customer = body.customer;
    let answer = { ok: true, state: card.state, order_number: "MM-1", total: 24, currency: "USD", test: true };
    if (body.action === "start") answer = await startCardOrder({ slug: body.store, items: body.items, customer: body.customer, from: origin === base(server) ? onFile : origin }, deps, { secretKey: ["sk", "test", "Pretend0000000000000000"].join("_"), liveAllowed: false, siteUrl: app });
    if (body.action === "leave") answer = { ...answer, state: "closed" };
    return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(answer) });
  });
  const here = (address) => address.replace(onFile, base(server)).replace("{CHECKOUT_SESSION_ID}", "cs_test_Pretend1").replaceAll("&", "&amp;");
  await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ contentType: "text/html", body: `<title>Pretend Stripe</title><a id="paid" href="${here(card.done)}">Pay</a> <a id="left" href="${here(card.left)}">Back</a>` }));
  return card;
}
for (const [lookName, server, viewport, size] of [["light", light, wide, "computer"], ["dark", dark, phone, "phone"]]) jobs.push(visit(server, "/shop", viewport, async (page, { errors, asked }) => {
  const label = `paying by card on the ${lookName} website, ${size}`, home = base(server);
  const card = await pretendCard(page, server);
  const toStripe = async () => { await page.getByRole("button", { name: /by card/i }).click(); await page.waitForURL("https://checkout.stripe.com/**"); };
  await page.getByRole("button", { name: /add to cart/i }).first().click();
  await page.getByRole("button", { name: /check ?out/i }).first().click();
  for (const [name, value] of Object.entries({ Email: "sam@example.com", "Full name": "Sam Shopper", "Street address": "1 Main St", City: "Springfield", State: "IL", "ZIP code": "62701" })) { const box = page.getByLabel(name).and(page.locator("input")); if (await box.count()) await box.first().fill(value); }
  await toStripe();
  ok(`${label}: the browser names the website, and Stripe is told to come back there`, card.origins.at(-1) === home && card.done.startsWith(`${onFile}/shop?card=done`) && card.left === `${onFile}/shop?card=back`, `${card.origins.at(-1)} ${card.done}`);
  await page.locator("#left").click();
  await page.getByTestId("card-left").waitFor();
  ok(`${label}: Stripe's back link leads to the checkout on the website, cart and typed words still there`, page.url() === `${home}/shop/checkout` && card.actions.at(-1) === "leave" && (await page.getByLabel("Email").and(page.locator("input")).first().inputValue()) === "sam@example.com" && (await page.locator("#root").textContent()).includes("Speckled mug"), page.url());
  await toStripe();
  card.state = "paid";
  await page.locator("#paid").click();
  await page.getByTestId("card-paid").waitFor();
  await page.waitForTimeout(300); await shot(page, `${lookName}-${size}-6-thank-you`);
  const thanks = await page.getByTestId("card-paid").innerText();
  ok(`${label}: the thank-you stands on the website, inside its menu, and reads well`, new URL(page.url()).origin === home && !page.url().includes("card=") && await page.locator(".site-bar").isVisible() && thanks.includes("MM-1") && thanks.includes("Speckled mug") && await fits(page) && !(await faint(page)).length, `${page.url()} ${(await faint(page)).slice(0, 6).join(" | ")} ${flat(thanks)}`);
  await page.getByRole("button", { name: "Keep shopping" }).click(); await seen(page, "Small bowl");
  ok(`${label}: keep shopping leads to the shop on the website with an empty cart`, page.url().startsWith(`${home}/shop`) && !(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes("v1"))), page.url());
  ok(`${label}: no script errors, and nothing went to our own address`, !errors.length && asked.every((url) => url.origin !== app), errors.slice(0, 3).join(" | "));
}));
// One ticket: a time from the booking page and a mug from the shop, one checkout, paid by card, the mug waits at the class.
const rpcAnswers = async (page, extra) => {
  const asked = [];
  // The list of free times "cannot be read" here, so the page offers every time inside the opening hours.
  for (const [name, answer] of Object.entries({ get_public_booking_slots: { refuse: "not here" }, ...extra })) await page.route(`**/rpc/${name}`, (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const body = JSON.parse(route.request().postData() || "{}"), result = typeof answer === "function" ? answer(body) : answer;
    asked.push([name, body]);
    return route.fulfill({ status: result?.refuse ? 400 : 200, contentType: "application/json", headers, body: JSON.stringify(result?.refuse ? { message: result.refuse, code: "P0001" } : result) });
  });
  return (name) => asked.filter(([item]) => item === name).map(([, body]) => body);
};
const pickup = { mode: "flat", flat_fee: 6, free_over: null, pickup_allowed: true, pickup_note: "Side door." };
const pickTime = async (page, service, nth = 1) => {
  await page.goto(new URL("/book", page.url()).href); await seen(page, "Wheel class");
  await page.getByRole("radio", { name: new RegExp(service) }).check({ force: true });
  await page.locator("#book-day").selectOption({ index: nth });
  await page.locator(".booking-slot input").nth(2).check({ force: true });
};
for (const [lookName, server, viewport, size] of [["light", light, wide, "computer"], ["dark", dark, phone, "phone"], ["light", light, phone, "phone"]]) jobs.push(visit(server, "/shop", viewport, async (page, { errors }) => {
  const label = `one ticket on the ${lookName} website, ${size}`, home = base(server);
  const card = await pretendCard(page, server);
  let taken = false;
  const calls = await rpcAnswers(page, { get_public_store_status: { accepting: true }, get_public_store_shipping: pickup, submit_public_booking_request: () => (taken ? { refuse: "That time is no longer available. Please choose another." } : { request_code: "BOOK-ABC123DEF456", status: "requested" }) });
  await pickTime(page, "Wheel class");
  await shot(page, `${lookName}-${size}-7-add-time`);
  await page.getByRole("button", { name: "Add to my ticket" }).click();
  await page.getByTestId("book-ticket").waitFor();
  ok(`${label}: a time goes on the ticket without asking for a name, and nothing is sent yet`, calls("submit_public_booking_request").length === 0 && await fits(page) && !(await faint(page)).length, (await faint(page)).slice(0, 4).join(" | "));
  await page.getByRole("link", { name: "Look in the shop" }).click(); await seen(page, "Speckled mug");
  await page.getByRole("button", { name: /add to cart/i }).first().click();
  const drawer = page.getByTestId("store-drawer"); await drawer.waitFor(); await page.waitForTimeout(350);
  await shot(page, `${lookName}-${size}-8-ticket`);
  const held = flat(await drawer.innerText());
  ok(`${label}: the ticket holds the time and the mug, and reads well`, /Your ticket \(2\)/.test(held) && held.includes("Wheel class") && held.includes("Speckled mug") && await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1) && !(await faint(page)).length, `${held.slice(0, 160)} ${(await faint(page)).slice(0, 4).join(" | ")}`);
  await drawer.getByRole("button", { name: "Checkout" }).click();
  await page.getByLabel(/Keep it for me at Wheel class/).check();
  ok(`${label}: the mug can wait at the class, free, and no address is asked for`, await page.getByTestId("store-address").count() === 0 && (await page.getByTestId("store-shipping-lines").textContent()).includes("Free"));
  await page.locator("#field-email").fill("sam@example.com"); await page.locator("#field-name").fill("Sam Shopper");
  await page.waitForTimeout(200); await shot(page, `${lookName}-${size}-9-ticket-checkout`);
  ok(`${label}: the checkout fits and reads well`, await fits(page) && !(await faint(page)).length, (await faint(page)).slice(0, 6).join(" | "));
  taken = true;
  await page.getByRole("button", { name: /by card/i }).click();
  await page.getByText(/That time was just taken/).waitFor();
  ok(`${label}: a time that was just taken is said before anybody pays`, !card.actions.includes("start"));
  taken = false;
  await page.getByRole("button", { name: /by card/i }).click(); await page.waitForURL("https://checkout.stripe.com/**");
  const request = calls("submit_public_booking_request").at(-1);
  ok(`${label}: the business gets the request with the products named, and the order names the appointment`, request.contact_name_value === "Sam Shopper" && /pick up their shop order at this appointment: 1 x Speckled mug/.test(request.notes_value) && card.customer.delivery_method === "pickup" && /^KEEP FOR THE APPOINTMENT: Wheel class, .*\(BOOK-ABC123DEF456\)/.test(card.customer.note), `${request.notes_value} / ${card.customer?.note}`);
  await page.locator("#left").click(); await page.getByTestId("card-left").waitFor();
  const before = calls("submit_public_booking_request").length;
  await page.getByRole("button", { name: /by card/i }).click(); await page.waitForURL("https://checkout.stripe.com/**");
  ok(`${label}: leaving the card page and trying again never asks for the time twice`, calls("submit_public_booking_request").length === before);
  card.state = "paid"; await page.locator("#paid").click(); await page.getByTestId("card-paid").waitFor(); await page.waitForTimeout(300);
  await shot(page, `${lookName}-${size}-10-ticket-paid`);
  const thanks = flat(await page.getByTestId("card-paid").innerText());
  ok(`${label}: the last page shows the paid mug, the time with its code, and that it is not confirmed yet`, ["BOOK-ABC123DEF456", "Speckled mug", "Your order waits for you here", "still has to confirm"].every((part) => thanks.includes(part)) && await fits(page) && !(await faint(page)).length, `${thanks.slice(0, 300)} ${(await faint(page)).slice(0, 4).join(" | ")}`);
  ok(`${label}: afterwards the ticket is empty, no personal words stay behind, no script errors`, await page.evaluate(() => !/ticket|sam@/i.test(JSON.stringify({ ...localStorage, ...sessionStorage }))) && !errors.length, errors.slice(0, 2).join(" | "));
}));
jobs.push(visit(light, "/shop", phone, async (page) => {
  const calls = await rpcAnswers(page, { get_public_store_status: { accepting: true }, submit_public_booking_request: { request_code: "BOOK-ONLYTIME0001", status: "requested" } });
  await pickTime(page, "Glaze night"); await page.getByRole("button", { name: "Add to my ticket" }).click(); await pickTime(page, "Wheel class", 2); await page.getByRole("button", { name: "Add to my ticket" }).click();
  await page.getByRole("link", { name: "Go to checkout" }).click();
  await page.locator("#field-email").fill("sam@example.com"); await page.locator("#field-name").fill("Sam Shopper");
  await page.getByRole("button", { name: "Send my request" }).click(); await page.getByTestId("ticket-asked").waitFor(); await page.waitForTimeout(200);
  await shot(page, "light-phone-11-only-times");
  ok("a ticket with only times: one button sends both, nothing is paid", calls("submit_public_booking_request").length === 2 && (await page.getByTestId("ticket-times").locator("li").count()) === 2 && await fits(page) && !(await faint(page)).length, (await faint(page)).join(" | "));
}));
jobs.push(visit(light, "/shop", wide, async (page) => {
  await rpcAnswers(page, { get_public_store_status: null });
  await pickTime(page, "Wheel class");
  ok("a shop that is not open: no ticket is offered, asking for a time works as before", await page.getByTestId("ticket-offer").count() === 0 && await page.getByRole("button", { name: "Send request" }).isVisible());
}));
jobs.push(visit(own, "/book/maple-moss", wide, async (page) => { await rpcAnswers(page, { get_public_store_status: { accepting: true } }); await page.locator("#book-service").waitFor(); ok("on our own address the booking page has no ticket", await page.getByText(/my ticket/i).count() === 0); }));
const words = async (page) => flat(await page.locator("body").innerText());
jobs.push(visit(light, "/shop", wide, async (page) => {
  const html = await page.content();
  ok("without scripts the shop's words are there, and the main address is this website's own /shop, not ours", (await words(page)).includes("Speckled mug") && await page.locator('link[rel="canonical"]').evaluateAll((links) => links.length === 1 && links[0].href === `${location.origin}/shop`) && !html.includes("app.example.com"));
}, { javaScriptEnabled: false }));
jobs.push(visit(quiet, "/shop", wide, async (page) => ok("a website that asked not to be listed: the shop says so without scripts", (await page.locator('meta[name="robots"]').getAttribute("content")) === "noindex"), { javaScriptEnabled: false }));
jobs.push(visit(quiet, "/book", wide, async (page) => { await seen(page, "Wheel class"); ok("and with scripts", (await page.locator('meta[name="robots"]').getAttribute("content")) === "noindex"); }));
jobs.push(visit(light, "/shop", wide, async (page) => { await seen(page, "Small bowl"); ok("with scripts the main address is the website's own", (await page.locator('link[rel="canonical"]').getAttribute("href")) === `${base(light)}/shop` && await page.locator('link[rel="icon"]').count() === 0); }));
jobs.push(visit(dark, "/shop/request", phone, async (page) => {
  await page.locator(".site-bar").waitFor(); await page.waitForTimeout(500); await shot(page, "dark-phone-5-request");
  ok("the request form opens on the website, reads well and leads back to its shop", (await page.getByRole("link", { name: "Back to store" }).getAttribute("href")) === "/shop" && await fits(page) && !(await faint(page)).length, (await faint(page)).slice(0, 6).join(" | "));
}));
for (const address of ["/shop/account"]) jobs.push(visit(light, address, wide, async (page) => { await page.getByRole("heading", { level: 1 }).waitFor(); ok("nobody can sign in on a client's address", await page.locator('input[type="password"]').count() === 0 && await page.locator(".site-bar").count() === 0); }));
jobs.push(visit(light, "/shop", wide, async (page) => { ok("My account leads to our own address", (await page.getByRole("link", { name: "My account" }).getAttribute("href")) === `${app}/store/maple-moss/account`); }));
for (const address of ["/owner", "/client", "/portal/login", "/store/maple-moss"]) jobs.push(visit(light, address, wide, async (page) => ok(`${address} does not exist on a client's address`, await page.locator("#root").count() === 0)));
jobs.push(visit(one, "/", phone, async (page) => { ok("one-page website on a phone: Shop and Book are buttons under the headline", await page.locator('.hero-actions a[href="/shop"]').isVisible() && await page.locator('.hero-actions a[href="/book"]').isVisible() && await fits(page)); await shot(page, "one-page-phone-home"); }));
jobs.push(visit(plain, "/shop", wide, async (page) => ok("a website without a store has no /shop", await page.locator("#root").count() === 0)));
for (const address of ["/shop", "/book", "/shop/checkout"]) jobs.push(visit(own, address, wide, async (page) => { await page.getByRole("heading", { level: 1 }).waitFor(); ok(`${address} on our own address is simply not found`, /not found|can.t find|doesn.t exist|page/i.test(await words(page)) && await page.locator(".site-bar").count() === 0); await shot(page, `own-address${address.replace(/\W/g, "-")}`); }));
jobs.push(visit(own, "/store/maple-moss", wide, async (page) => { await seen(page, "Speckled mug"); ok("the store on our own address is as before: no website menu, its own colors", await page.locator(".site-bar").count() === 0 && (await page.evaluate(() => getComputedStyle(document.querySelector(".store-theme")).getPropertyValue("--store-accent").trim())) === "#8a5a3c"); }));
await Promise.all(jobs);

await browser.close();
for (const server of [light, dark, one, quiet, plain, own]) server.close();
if (!process.env.DIST) fs.rmSync(dist, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll real-browser checks passed.");
process.exit(failures ? 1 : 0);

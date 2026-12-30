// Real-browser check of the "bubbles" store design (one shop's own page): the logo bubble, a glass bubble per product, the pop, the empty shop, phones, less motion, and a browser that cannot draw it.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: node scripts/manual/store-bubbles-e2e.mjs   (OUT=folder saves pictures)
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || import.meta.url);
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const look = { bg: "#fdf7f7", ink: "#1d2f4f", line: "#eaddd8", tint: "#f8ece8", muted: "#4f5b73", accent: "#a8284f", surface: "#ffffff", accent_dark: "#861f3e", heading_font: "serif", design: "bubbles", logo: "/brand/light-of-the-world-logo-v2.webp" };
const photo = (name) => `https://mock.supabase.co/storage/v1/object/public/p/${name}.png`;
const product = (i, image) => ({ id: `id${i}`, name: `Sample product ${i}`, slug: `p${i}`, base_price: 10 + i, short_description: "Sample text", image_url: image, image_urls: [], variants: [{ id: `v${i}`, title: "Default", price: 10 + i, available_quantity: 9, inventory_policy: "deny" }] });
const four = [product(1, photo("plain")), product(2, photo("room")), product(3, null), product(4, photo("blocked"))];

// Every browser gets a software graphics chip, so this also runs on a computer without one; "off" has none at all.
const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args });
const maker = await browser.newPage();
const pictures = Object.fromEntries(Object.entries(await maker.evaluate(() => {
  const draw = (plain) => { const c = Object.assign(document.createElement("canvas"), { width: 400, height: 400 }); const x = c.getContext("2d"); if (plain) { x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 400); } else { const g = x.createLinearGradient(0, 0, 400, 400); g.addColorStop(0, "#345"); g.addColorStop(1, "#ca8"); x.fillStyle = g; x.fillRect(0, 0, 400, 400); } x.fillStyle = "#b03050"; x.fillRect(120, 110, 160, 190); return c.toDataURL("image/png").split(",")[1]; };
  return { plain: draw(true), room: draw(false) };
})).map(([name, data]) => [name, Buffer.from(data, "base64")]));
await maker.close();

async function open({ width = 1440, height = 900, products = four, content = null, held = 20, reduced = false, from = browser, lookRow = look } = {}) {
  const ctx = await from.newContext({ viewport: { width, height }, reducedMotion: reduced ? "reduce" : "no-preference", hasTouch: width < 600, isMobile: width < 600 });
  const page = await ctx.newPage(); const problems = [];
  page.on("pageerror", (e) => problems.push(e.message));
  if (held) await page.addInitScript((t) => { window.__storeBubbleClock = t; }, held);
  const answers = { get_public_stripe_ready_commerce_storefront: { store: { name: "Sample Shop", slug: "x", currency: "USD", venmo_url: "https://venmo.com/u/x" }, products }, get_public_store_order_mode: { order_mode: "online" }, get_public_store_status: { accepting: true }, get_public_store_look: lookRow, get_public_commerce_website_content: content, get_public_commerce_request_form: { enabled: true } };
  await page.route("**/rest/v1/**", (route) => { const fn = route.request().url().split("/rpc/")[1]?.split("?")[0]; route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(answers[fn] ?? null) }); });
  await page.route("**/auth/v1/**", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "{}" }));
  await page.route("**/storage/v1/**", (route) => { const name = route.request().url().split("/").pop().replace(".png", ""); route.fulfill({ status: 200, contentType: "image/png", headers: name === "blocked" ? { "access-control-allow-origin": "https://elsewhere.example" } : cors, body: pictures[name] ?? pictures.room }); }); // "blocked" may be shown but not read back
  await page.goto(`${base}/store/x`, { waitUntil: "load" });
  await page.waitForSelector(".store-stage, .store-hero, .store-empty", { timeout: 60000 });
  await page.waitForTimeout(1500);
  return { page, ctx, problems };
}
const states = (page, where) => page.locator(where).evaluateAll((all) => all.map((e) => e.dataset.state));
const inked = (page, where) => page.locator(where).evaluateAll((all) => all.map((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 20) n += 1; return n / (d.length / 16); }));
const draw = (page, clock) => page.evaluate((t) => { window.__storeBubbleClock = t; window.dispatchEvent(new Event("storebubbles:draw")); }, clock);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const shot = async (page, name) => { if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/${name}.png` }); };

const jobs = {
  async computer() {
    const { page, ctx, problems } = await open();
    ok("the logo and every product sit in a bubble; a photo that may not be read back stays a normal picture under the glass", (await states(page, ".store-product-card .store-bubble")).join() === "live,live,live,glass" && (await states(page, ".store-stage-main")).join() === "live", (await states(page, ".store-bubble")).join());
    ok("the blocked photo is still visible", await page.locator(".store-product-card").nth(3).locator("img").evaluate((e) => getComputedStyle(e).visibility === "visible" && e.naturalWidth > 0));
    await page.locator("#products").scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await draw(page, 21);
    ok("each product's glass is really drawn", (await inked(page, ".store-product-card canvas")).every((v) => v > 0.25), String(await inked(page, ".store-product-card canvas")));
    const names = await page.locator(".store-product-open").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label")));
    ok("the bubbles are normal buttons that say which product they open, and the ones around the logo are skipped by the keyboard", names[0] === "View Sample product 1" && (await page.locator("button.store-stage-small").evaluateAll((all) => all.every((e) => e.tabIndex === -1 && e.getAttribute("aria-hidden") === "true"))));
    ok("the menu leaves out About and Contact while there is nothing to jump to", (await page.locator(".store-nav a").allInnerTexts()).join() === "Home,Shop");
    ok("the page does not scroll sideways and nothing broke", !(await sideways(page)) && problems.length === 0, problems.join());
    await page.locator(".store-product-open").first().click({ force: true }); // it floats, so it never stands still
    ok("a bubble opens the product with its whole photo", await page.locator("dialog.store-dialog[open]").isVisible());
    await page.keyboard.press("Escape"); await ctx.close();
  },
  async readable() {
    const { page, ctx } = await open({ products: [1, 2, 3, 4, 5, 6].map((i) => product(i, null)) });
    let worst = 1;
    for (const at of [0, 0.35, 0.7, 1]) for (const t of [20, 33, 61]) {
      await page.evaluate((v) => window.scrollTo({ top: v * (document.documentElement.scrollHeight - window.innerHeight), behavior: "instant" }), at); await page.waitForTimeout(80);
      worst = Math.min(worst, await page.evaluate((clock) => {
        window.__storeBubbleClock = clock; window.dispatchEvent(new Event("storebubbles:draw"));
        const c = document.querySelector(".store-sky canvas"); const s = Object.assign(document.createElement("canvas"), { width: 480, height: 300 }); const x = s.getContext("2d"); x.drawImage(c, 0, 0, 480, 300);
        const d = x.getImageData(0, 0, 420, 300).data; const lin = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4); const all = [];
        for (let i = 0; i < d.length; i += 4) all.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
        return all.sort((a, b) => a - b)[Math.floor(all.length * 0.002)];
      }, t));
    }
    const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (hex) => (worst + 0.05) / (lum(hex) + 0.05);
    const muted = await page.locator("main.store-theme").evaluate((e) => getComputedStyle(e).getPropertyValue("--store-muted").trim());
    ok("text stays readable on the darkest spots of the moving sky (4.5 to 1 or better)", ratio("#1d2f4f") >= 4.5 && ratio(muted) >= 4.5, `text ${ratio("#1d2f4f").toFixed(2)}, soft text ${muted} ${ratio(muted).toFixed(2)}`);
    await ctx.close();
  },
  async pop() {
    const { page, ctx, problems } = await open({ held: 0 });
    const button = page.locator(".store-product-card .wide-btn");
    await button.nth(0).click(); await button.nth(1).click({ timeout: 2000 }).catch(() => {});
    await page.waitForSelector("dialog.store-drawer[open]", { timeout: 15000 }); await page.waitForTimeout(800);
    const lines = await page.locator(".store-cart-line").count();
    ok("adding pops the glass, then the cart opens with everything that was tapped", lines >= 1 && problems.length === 0, `${lines} lines ${problems.join()}`);
    await page.getByRole("button", { name: "Checkout" }).click(); await page.waitForTimeout(400);
    ok("the checkout is calm: no sky, no bubbles", (await page.locator(".store-sky, .store-bubble").count()) === 0 && (await page.locator('main[data-view="checkout"]').count()) === 1);
    await shot(page, "checkout"); await ctx.close();
    // The same pop on a held clock: half a second in, the glass is gone and the product is still there; then a new bubble grows.
    const held = await open(); const first = ".store-product-card .store-bubble canvas"; const at = async (t) => { await held.page.evaluate((clock) => { window.__storeBubbleClock = clock; window.dispatchEvent(new Event("storebubbles:draw")); }, t); return (await inked(held.page, first))[0]; };
    await held.page.locator(first).first().evaluate((el) => el.scrollIntoView({ block: "center" })); await held.page.waitForTimeout(300);
    const whole = await at(20); await held.page.locator(".store-product-card .wide-btn").first().evaluate((el) => el.click()); const gone = await at(20.5); const back = await at(22);
    ok("the glass is really gone after the pop, the product stays, and the bubble comes back", gone < whole * 0.6 && gone > 0.03 && Math.abs(back - whole) < 0.05, `${whole} ${gone} ${back}`); await held.ctx.close();
  },
  async empty() {
    const { page, ctx, problems } = await open({ products: [] });
    ok("a shop without products already looks finished: logo bubble, lit bubbles, one opening line, no dead button", (await page.locator(".store-stage-main").count()) === 1 && (await page.locator(".store-shelf .store-bubble").count()) === 3 && (await page.getByText("Our shop is opening soon.").count()) === 1 && (await page.locator(".store-hero-cta").count()) === 0 && problems.length === 0);
    await shot(page, "empty"); await ctx.close();
  },
  async phone() {
    for (const [width, products] of [[390, four], [360, Array.from({ length: 10 }, (_, i) => product(i, photo(i % 2 ? "plain" : "room")))], [820, four]]) {
      const { page, ctx, problems } = await open({ width, height: 844, products });
      const head = await page.locator(".store-header").evaluate((e) => e.getBoundingClientRect().height);
      ok(`${width} px wide: fits, and the header stays small`, !(await sideways(page)) && head <= 130 && problems.length === 0, `header ${head}`);
      await shot(page, `phone-${width}`); await ctx.close();
    }
  },
  async calm() {
    const { page, ctx } = await open({ held: 0, reduced: true });
    await page.waitForTimeout(500);
    const picture = () => page.locator(".store-stage-main canvas").evaluate((c) => c.toDataURL().length + c.toDataURL().slice(3000, 3400));
    const first = await picture(); await page.waitForTimeout(700);
    ok("with less motion asked for, everything is drawn once and stands still", first === (await picture()) && (await inked(page, ".store-stage-main canvas"))[0] > 0.4 && (await page.locator(".store-stage-main").evaluate((e) => getComputedStyle(e).animationName)) === "none");
    await page.locator(".store-product-card .wide-btn").first().click();
    ok("and the cart opens at once, without the pop", await page.locator("dialog.store-drawer[open]").isVisible()); await ctx.close();
  },
  async plain() {
    const off = await chromium.launch({ args: ["--disable-gpu", "--disable-3d-apis"] });
    const { page, ctx, problems } = await open({ from: off });
    ok("a browser that cannot draw the glass still shows every photo and the logo in plain glass", (await states(page, ".store-bubble")).every((s) => s === "plain") && (await page.locator(".store-stage-main img").isVisible()) && (await page.locator(".store-product-card img").first().isVisible()) && problems.length === 0, problems.join());
    await shot(page, "no-graphics"); await ctx.close(); await off.close();
  },
  async others() {
    const { page, ctx } = await open({ lookRow: { ...look, design: undefined, logo: "/brand/light-of-the-world-logo.png" } });
    ok("a shop without the design keeps its page: no bubbles, no sky, and the drawing code is not even loaded", (await page.locator(".store-bubble, .store-sky").count()) === 0 && (await page.locator(".store-hero").count()) === 1 && !(await page.evaluate(() => performance.getEntriesByType("resource").some((r) => /bubbles\/engine/.test(r.name)))));
    await ctx.close();
  },
};
const wanted = process.argv.slice(2); // names of the parts to run; none = all, three at a time
const list = Object.entries(jobs).filter(([name]) => !wanted.length || wanted.includes(name));
await Promise.all([0, 1, 2].map(async () => { for (let job = list.shift(); job; job = list.shift()) await job[1]().catch((e) => ok(`${job[0]} ran to the end`, false, e.message)); }));
await browser.close();
if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");

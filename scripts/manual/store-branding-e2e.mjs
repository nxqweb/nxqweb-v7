// Real-browser check of a shop with its own look (Light of the World): logo, serif heading, brand colors, and a normal shop keeps the default. Mocked Supabase. SHOT=dir saves screenshots. AXE=path adds axe.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const axeSource = process.env.AXE && fs.existsSync(process.env.AXE) ? fs.readFileSync(process.env.AXE, "utf8") : "";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const product = (id, name, price) => ({ id, name, slug: id, status: "active", base_price: price, image_url: null, short_description: "Hand-poured with all-natural wax", variants: [{ id: id + "v", title: "Default", price, available_quantity: 5, inventory_policy: "deny" }], image_urls: [] });
const look = { bg: "#fdf9f6", ink: "#1d2f4f", muted: "#4f5b73", accent: "#a8284f", accent_dark: "#861f3e", heading_font: "serif", logo: "/brand/light-of-the-world-logo.png" };
const rpc = (name, slug) => ({
  get_public_stripe_ready_commerce_storefront: () => ({ store: { name, slug: "x", currency: "USD", venmo_url: "https://venmo.com/u/x" }, products: [product("rose", "Rose Petal Candle", 24), product("pumpkin", "Pumpkin Patch Bowl", 32)] }),
  get_public_store_order_mode: () => ({ order_mode: "online" }), get_public_store_profile: () => ({}), get_public_store_accounts_status: () => ({ accounts_enabled: false }),
  get_public_commerce_request_form: () => ({ enabled: true }), get_public_commerce_website_content: () => null, get_public_store_status: () => ({ accepting: true }), get_public_store_look: () => (slug.startsWith("light") ? look : {}),
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" }).catch(() => chromium.launch());
async function open(slug, name, scheme = "light") {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage(); const handlers = rpc(name, slug);
  await page.route("**/rest/v1/rpc/**", (route) => { const fn = route.request().url().split("/rpc/")[1].split("?")[0]; route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(fn in handlers ? handlers[fn]() : {}) }); });
  await page.route("**/rest/v1/**", (route) => route.request().url().includes("/rpc/") ? route.fallback() : route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "[]" }));
  await page.route("**/auth/v1/**", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "{}" }));
  await page.goto(`${base}/store/${slug}`, { waitUntil: "networkidle" }); await page.waitForTimeout(500);
  return { page, ctx };
}
async function axeCheck(page, label) {
  if (!axeSource) return; await page.waitForTimeout(900); await page.evaluate(axeSource);
  const v = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.filter((x) => ["serious", "critical"].includes(x.impact)).map((x) => `${x.id}:${x.nodes.length}`));
  ok(`axe: ${label} has no serious or critical issues`, v.length === 0, v.join(","));
}
let { page, ctx } = await open("light-of-the-world-abc", "Light of the World Candles and Soap");
ok("branded shop: logo shows and loads", await page.locator("img.store-logo").evaluate((el) => el.complete && el.naturalWidth > 0));
ok("branded shop: navy text and rose accent are applied", (await page.locator("main.store-theme").evaluate((el) => getComputedStyle(el).getPropertyValue("--store-ink").trim())) === "#1d2f4f" && (await page.locator("main.store-theme").evaluate((el) => getComputedStyle(el).getPropertyValue("--store-accent").trim())) === "#a8284f");
ok("branded shop: heading is a serif font", /Georgia|Times/.test(await page.locator("h1").evaluate((el) => getComputedStyle(el).fontFamily)));
ok("branded shop: no sideways scroll at 390px", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/branded.png`, fullPage: false });
await axeCheck(page, "branded shop");
await ctx.close();
({ page, ctx } = await open("light-of-the-world-abc", "Light of the World Candles and Soap", "dark"));
await axeCheck(page, "branded shop (dark scheme)");
await ctx.close();
({ page, ctx } = await open("some-other-shop", "Some Other Shop"));
ok("a normal shop keeps the default look: no logo, no branded marker", (await page.locator("img.store-logo").count()) === 0 && (await page.locator("main[data-branded]").count()) === 0 && (await page.locator("main.store-theme").evaluate((el) => getComputedStyle(el).getPropertyValue("--store-accent").trim())) === "#8a5a3c");
await ctx.close();
// ===== the owner page
{
  const user = { id: "00000000-0000-0000-0000-0000000000aa", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {} };
  const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
  const octx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await octx.addInitScript(([x]) => { try { localStorage.setItem("sb-mock-auth-token", JSON.stringify(x)); } catch { /* ignore */ } }, [session]);
  const op = await octx.newPage(); const saved = [];
  await op.route("**/rest/v1/rpc/**", (route) => { const fn = route.request().url().split("/rpc/")[1].split("?")[0]; if (fn === "owner_set_store_look") saved.push(route.request().postDataJSON()); route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(fn === "get_public_store_look" ? look : { success: true, message: "Saved the look." }) }); });
  await op.route("**/rest/v1/**", (route) => route.request().url().includes("/rpc/") ? route.fallback() : route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: route.request().url().includes("/owner_users") ? JSON.stringify([{ id: "o1", auth_user_id: user.id }]) : route.request().url().includes("/commerce_storefronts") ? JSON.stringify([{ store_name: "Light of the World", store_slug: "light-of-the-world-abc", status: "active", look: { ...look, logo: "/brand/light-of-the-world-logo-v2.webp" } }, { store_name: "New Shop", store_slug: "new-shop", status: "setup_pending", look: null }]) : "[]" }));
  await op.route("**/auth/v1/**", (route) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(user) }));
  await op.goto(`${base}/owner/store-look`, { waitUntil: "networkidle" }); await op.waitForTimeout(400);
  ok("owner page: nothing to edit until a store is loaded", (await op.getByTestId("look-ok").count()) === 0);
  await op.getByLabel("Store", { exact: true }).selectOption("new-shop"); await op.getByRole("button", { name: "Load this store" }).click(); await op.waitForTimeout(400);
  ok("owner page: a store without a look says so, and a store that is not open yet is marked", /no saved look yet/.test(await op.getByRole("status").first().innerText()) && /New Shop \(not open yet\)/.test(await op.getByLabel("Store", { exact: true }).innerText()));
  await op.getByLabel("Store", { exact: true }).selectOption("light-of-the-world-abc"); await op.getByRole("button", { name: "Load this store" }).click(); await op.waitForTimeout(400);
  ok("owner page: loading shows the saved colors and says it is readable", (await op.getByTestId("look-ok").count()) === 1 && (await op.getByLabel("Main text").inputValue()) === "#1d2f4f");
  ok("owner page: the saved .webp logo stands in the box and is shown", (await op.getByLabel(/Logo file/).inputValue()) === "/brand/light-of-the-world-logo-v2.webp" && (await op.getByAltText("The logo of this store").evaluate((el) => el.complete && el.naturalWidth > 0)));
  if (process.env.SHOT) await op.screenshot({ path: `${process.env.SHOT}/owner-look.png`, fullPage: true });
  await op.getByLabel("Main text").fill("#ffffff"); await op.waitForTimeout(150);
  ok("owner page: white text on the cream page is flagged and Save is disabled", /hard to read/.test(await op.getByTestId("look-problem").innerText()) && (await op.getByRole("button", { name: "Save look" }).isDisabled()));
  await op.getByLabel("Main text").fill("#1d2f4f"); await op.waitForTimeout(150);
  await op.getByRole("button", { name: "Save look" }).click(); await op.waitForTimeout(300);
  ok("owner page: Save sends the store and its look; nothing sideways at 390px", saved.length === 1 && saved[0].store_slug_value === "light-of-the-world-abc" && saved[0].look_value.ink === "#1d2f4f" && !(await op.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await axeCheck(op, "owner store look page");
  await op.goto(`${base}/client/billing`, { waitUntil: "networkidle" }); await op.waitForTimeout(400);
  ok("a client page opened with the owner login says so instead of an error", (await op.getByTestId("owner-on-client-page").count()) === 1 && (await op.getByRole("alert").count()) === 0 && (await op.getByRole("link", { name: "Go to the owner pages" }).getAttribute("href")) === "/owner");
  if (process.env.SHOT) await op.screenshot({ path: `${process.env.SHOT}/owner-on-client.png` });
  await octx.close();
}
await browser.close();
if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");

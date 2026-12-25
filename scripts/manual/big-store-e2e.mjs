// Browser check of stores with many products, against a PRETEND backend: a shopper in a store of 600 products (draft migration 77), a client bringing in a spreadsheet,
// showing and hiding many products at once, and the owner giving a store more room.
// Run the app first (VITE_SUPABASE_URL=https://pretend.supabase.test VITE_SUPABASE_ANON_KEY=pretend npx vite --port 5199), then: node scripts/manual/big-store-e2e.mjs [folder for pictures]
import { createRequire } from "node:module";
import fs from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const out = process.argv[2] || "";
if (out) fs.mkdirSync(out, { recursive: true });
let failures = 0;
const ok = (name, good, extra = "") => { console.log(`${good ? "PASS" : "FAIL"}  ${name}${good ? "" : ` ${extra}`}`); if (!good) failures += 1; };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: { business_name: "Maple & Wick" }, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const client = { id: "1d6f34f7", business_name: "Maple & Wick", status: "approved", billing_status: "active", billing_provider: "manual", monthly_price: 150, notes: "", auth_user_id: user.id, product_family_slug: "commerce", product_tier_key: "growth" };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
const refused = (message) => ({ refused: message });
const browser = await chromium.launch();

async function open(path, rpc, { signedIn = false, cart = null, ...options } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce", acceptDownloads: true, ...options })).newPage();
  const seen = { calls: [], errors: [], asked: [] };
  page.on("pageerror", (error) => seen.errors.push(String(error)));
  page.on("dialog", (dialog) => { seen.asked.push(dialog.message()); void dialog.accept(); });
  await page.addInitScript(([s, basket]) => {
    if (s) localStorage.setItem("sb-pretend-auth-token", JSON.stringify(s));
    if (basket && !localStorage.getItem("nxq-cart-v1-big")) localStorage.setItem("nxq-cart-v1-big", basket);
    localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); localStorage.setItem("nxq-guide-welcomed-v1", "1");
  }, [signedIn ? session : null, cart]);
  await page.route("https://example.com/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#8a7"/></svg>' }));
  await page.route("**/auth/v1/**", (route) => json(route, route.request().url().includes("/user") ? user : {}));
  await page.route("**/functions/v1/**", (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers }) : json(route, {})));
  await page.route("**/storage/v1/**", (route) => (route.request().method() === "OPTIONS" ? route.fulfill({ status: 204, headers }) : json(route, [])));
  await page.route("**/rest/v1/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const name = /\/rpc\/([a-z_]+)/.exec(route.request().url())?.[1];
    if (!name) return json(route, (route.request().headers().accept || "").includes("pgrst.object") ? client : [client]);
    const args = JSON.parse(route.request().postData() || "{}");
    seen.calls.push({ name, args });
    const answer = name in rpc ? await rpc[name](args) : {};
    return answer?.refused ? json(route, { message: answer.refused, code: "P0001" }, 400) : json(route, answer);
  });
  await page.goto(`${base}${path}`);
  return { page, seen, times: (name) => seen.calls.filter((call) => call.name === name).length };
}
const shot = async (page, name) => { if (out) await page.screenshot({ path: `${out}/${name}.png` }); };

// ---- a store of 600 products, answered the way draft 77 answers
const id = (n) => `${(n * 7_000_000).toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
const categories = [{ slug: "candles", name: "Candles", sort_order: 1, parents: [] }, { slug: "mugs", name: "Mugs", sort_order: 2, parents: [] }];
const all = Array.from({ length: 600 }, (_, n) => ({
  id: id(n), name: `${n % 2 ? "Clay mug" : "Pine candle"} ${n}`, slug: `item-${n}`, short_description: `Made by hand, number ${n}.`, description: `The whole story of item ${n}.`, base_price: 5 + n, compare_at_price: null, featured: false, requires_shipping: true,
  image_urls: [`https://example.com/${n}.svg`], category: categories[n % 2], created_at: "2026-01-01T00:00:00Z", updated_at: new Date(Date.UTC(2026, 0, 1) - n * 60_000).toISOString(),
  variants: [{ id: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`, title: "Default", price: 5 + n, available_quantity: 9, inventory_policy: "deny" }],
}));
const short = ({ image_urls: images, category, description: _description, short_description: text, ...rest }) => ({ ...rest, text, image_url: images[0], category: category.slug });
const store = { name: "Maple & Wick", slug: "big", currency: "USD", venmo_url: "https://venmo.com/u/maple" };
let broken = false;
const shop = {
  get_public_stripe_ready_commerce_storefront: () => ({ store, products: all.slice(0, 48), shelf: { total: 600, parts: 2, on_sale: false, sold_out: false, prices: [5, 154, 304, 454, 604], categories: categories.map((category) => ({ ...category, count: 300 })) } }),
  get_public_store_shelf_part: ({ part_number: part }) => (broken ? refused("offline") : all.filter((_, n) => (n < 300) === (part === 1)).map(short)),
  get_public_store_products: ({ product_slugs: slugs, variant_ids: variants }) => all.filter((product) => slugs.includes(product.slug) || variants.includes(product.variants[0].id)),
  get_public_store_order_mode: () => ({ order_mode: "online" }), get_public_store_accounts_status: () => ({ accounts_enabled: false }),
};

await Promise.all([
  (async () => {
    const { page, seen, times } = await open("/store/big", shop);
    await page.getByText("Showing 24 of 600").or(page.getByText("Showing 48 of 600")).waitFor();
    ok("a big store opens with its first products only", times("get_public_store_shelf_part") === 0);
    await shot(page, "store-first");
    const search = page.getByRole("searchbox").first();
    await search.fill("mug 577");
    await page.getByText("Clay mug 577").first().waitFor();
    ok("a search finds a product that was not among the first ones", times("get_public_store_shelf_part") === 2);
    await search.fill("");
    await page.getByRole("button", { name: /^Mugs/ }).first().click();
    await page.getByText(/Showing \d+ of 300/).waitFor();
    ok("a category counts all its products, and nothing is asked for twice", times("get_public_store_shelf_part") === 2);
    await page.getByRole("button", { name: "Show more products" }).click();
    ok("more products come on the same page", (await page.getByText(/Showing (48|96) of 300/).count()) === 1);
    ok("no page errors (search)", seen.errors.length === 0, seen.errors.join());
  })(),
  (async () => {
    const { page, seen, times } = await open("/store/big#product-item-588", shop, { cart: JSON.stringify([{ v: all[555].variants[0].id, q: 2 }, { v: all[1].variants[0].id, q: 1 }]) });
    await page.getByText("The whole story of item 588.").first().waitFor();
    ok("a link to one product opens it in full, without loading the whole store", times("get_public_store_shelf_part") === 0);
    await page.waitForFunction(() => (localStorage.getItem("nxq-cart-v1-big") || "").includes("555"));
    const kept = JSON.parse(await page.evaluate(() => localStorage.getItem("nxq-cart-v1-big")));
    ok("a remembered cart keeps products that are not among the first ones", kept.length === 2 && kept[0].q + kept[1].q === 3, JSON.stringify(kept));
    ok("no page errors (link and cart)", seen.errors.length === 0, seen.errors.join());
  })(),
]);
{
  broken = true;
  const { page } = await open("/store/big?q=mug+401", shop);
  await page.getByText("We could not look through the whole store.").waitFor();
  broken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText("Clay mug 401").first().waitFor();
  ok("a failed look says so, never 'nothing found', and trying again works (also from a shared search link)", true);
}

// ---- a client brings in a spreadsheet
const sheet = (n) => `Product name,Price,Quantity,Category,Description\n${Array.from({ length: n }, (_, i) => `Jar ${i + 1},${i + 4}.50,${i},Kitchen,Good jar`).join("\n")}\nBroken jar,soon,1,Kitchen,\nOld jar,3,1,Kitchen,\n`;
function portal({ products = [], remaining = 75, start = 0, flaky = [] } = {}) {
  const state = { products: [...products], messages: [], remaining };
  return { state, rpc: {
    get_my_commerce_catalog: () => ({ products: state.products }),
    get_commerce_usage_summary: () => ({ products_remaining: state.remaining, start_products_left: start }),
    get_my_commerce_categories: () => [], save_my_commerce_category: ({ category_payload: category }) => ({ id: "cat-1", name: category.name }), assign_my_commerce_product_category: () => ({ ok: true }),
    save_my_commerce_product: ({ product_payload: product }) => {
      if (flaky.includes(product.name)) { flaky.splice(flaky.indexOf(product.name), 1); return refused("timeout"); }
      if (state.remaining + start <= 0) return refused("Monthly Commerce product limit reached (75). Existing items can still be edited.");
      state.remaining -= 1;
      state.products.push({ id: `p${state.products.length}`, name: product.name, status: "draft", base_price: product.base_price, sku: null, attributes: [], variants: [] });
      return { id: `p${state.products.length}`, status: "draft" };
    },
    send_client_portal_message: ({ message_text: text }) => { state.messages.push(text); return {}; },
  } };
}
const file = (text, name = "my-list.csv") => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
await Promise.all([
  (async () => {
    const { rpc, state } = portal({ products: [{ id: "x", name: "Old jar", status: "active", sku: null, variants: [] }], flaky: ["Jar 7"] });
    const { page, seen } = await open("/client/commerce/import", rpc, { signedIn: true });
    await page.locator("input[type=file]:enabled").setInputFiles(file(sheet(30)));
    await page.getByRole("button", { name: "Bring in 30 products" }).waitFor();
    ok("the page shows what it made of the file before anything is saved", (await page.getByText("30 products ready to bring in").count()) === 1 && state.products.length === 1);
    ok("lines it is not sure about are listed with the reason", (await page.getByText("2 lines left out, and why").count()) === 1);
    await page.getByRole("heading", { name: "2. Check it" }).evaluate((heading) => window.scrollTo(0, heading.getBoundingClientRect().top + window.scrollY - 90));
    await shot(page, "import-check");
    await page.getByRole("button", { name: "Bring in 30 products" }).click();
    await page.getByText("29 products are in your store as private drafts.").waitFor();
    ok("one failed save is told, and only that one is offered again", (await page.getByRole("button", { name: "Bring in 1 product" }).count()) === 1, await page.getByTestId("import-check").innerText());
    await page.getByRole("button", { name: "Bring in 1 product" }).click();
    await page.getByText("1 product is in your store as a private draft.").waitFor();
    ok("after trying again everything is there once", state.products.length === 31 && new Set(state.products.map((product) => product.name)).size === 31);
    ok("the file itself never leaves the browser, and nothing goes live", !seen.calls.some((call) => /live/.test(call.name)) && !JSON.stringify(seen.calls).includes("Broken jar"));
    await shot(page, "import-done");
    ok("no page errors (import)", seen.errors.length === 0, seen.errors.join());
  })(),
  (async () => {
    const { rpc, state } = portal({ remaining: 10 });
    const { page } = await open("/client/commerce/import", rpc, { signedIn: true, viewport: { width: 390, height: 844 } });
    await page.locator("input[type=file]:enabled").setInputFiles(file(sheet(30)));
    await page.getByRole("button", { name: "Bring in 10 products" }).waitFor();
    await page.getByRole("button", { name: "Ask for room for all of them" }).click();
    await page.getByText("We got your request.").waitFor();
    ok("past the plan's number: only what fits comes in, and one press asks the team for more", state.messages.length === 1 && /31 products/.test(state.messages[0]) && /not agreed to pay/.test(state.messages[0]), state.messages[0]);
    ok("the page fits a phone", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.locator(".product-import-table").scrollIntoViewIfNeeded();
    await shot(page, "import-phone");
  })(),
  (async () => {
    const { rpc } = portal();
    const { page } = await open("/client/commerce/import", rpc, { signedIn: true });
    await page.locator("input[type=file]:enabled").setInputFiles(file("What,Euros\nBig bowl,12\nSmall bowl,8\n"));
    await page.getByText("Tell us which column has the name and the price").waitFor();
    await page.getByLabel(/Product name/).selectOption({ label: "What" });
    await page.getByLabel(/^Price/).selectOption({ label: "Euros" });
    ok("a list with other column names works after pointing at two columns", await page.getByRole("button", { name: "Bring in 2 products" }).isVisible());
    await page.locator("input[type=file]").setInputFiles(file("just some words", "notes.txt"));
    ok("a file that is not a list gets a plain answer", await page.getByRole("alert").getByText("We found no list in this file.").isVisible().catch(() => false) || (await page.getByRole("alert").innerText()).includes("no list"));
  })(),
]);

// ---- showing many at once on the Live store page
{
  const products = Array.from({ length: 120 }, (_, n) => ({ id: `p${n}`, name: n < 30 ? `Winter scarf ${n}` : `Summer hat ${n}`, status: "draft", base_price: n === 5 ? 0 : 10, image_url: n % 2 ? "https://example.com/a.svg" : null }));
  const rpc = {
    get_my_stripe_ready_storefront_settings: () => ({ store_name: "Maple & Wick", store_slug: "big", status: "active", venmo_url: "https://venmo.com/u/maple", public_url: "/store/big", products }),
    get_my_store_profile: () => ({}), get_my_store_order_mode: () => ({ order_mode: "online" }), get_public_store_accounts_status: () => ({ accounts_enabled: false }),
    set_my_commerce_product_live: ({ product_uuid: product, make_active: live }) => { products.find((item) => item.id === product).status = live ? "active" : "draft"; return { ok: true }; },
  };
  const { page, seen, times } = await open("/client/commerce/live", rpc, { signedIn: true });
  const box = page.locator('[data-tour="live-visibility"]');
  await box.getByText("Showing 50 of 120").waitFor();
  await box.getByLabel("Find a product").fill("scarf");
  await box.getByText("30 of 120 found").waitFor();
  await box.getByRole("button", { name: "Make these visible" }).click();
  await page.getByText("29 products are now visible.").waitFor();
  ok("only the products found by typing are shown, the one without a price stays hidden, and it asks once", products.filter((product) => product.status === "active").length === 29 && products[5].status === "draft" && times("set_my_commerce_product_live") === 29 && seen.asked.length === 1 && /no photo/.test(seen.asked[0]) && /Winter scarf 5/.test(seen.asked[0]), seen.asked.join());
  await shot(page, "live-many");
  await box.getByLabel("Find a product").fill("");
  await box.getByRole("button", { name: "Hide all" }).click();
  await page.getByText("29 products are now hidden.").waitFor();
  ok("hiding all works the same way", products.every((product) => product.status === "draft"));
  ok("no page errors (live store)", seen.errors.length === 0, seen.errors.join());
}

// ---- the owner gives a store more room
{
  const row = { client_id: "c1", business_name: "Maple & Wick", contact_email: "client@example.com", monthly_price: 100, tier_key: "growth", monthly_product_limit: 75, monthly_image_limit: 300, max_image_bytes: 10485760, products_used: 3, images_used: 9, products_remaining: 72, images_remaining: 291, resets_at: "2027-01-01T00:00:00Z", has_override: false };
  const owner = (more) => ({ is_nxq_owner: () => true, get_owner_commerce_usage_summaries: () => [{ ...row, ...more }], owner_set_store_limits: () => ({}) });
  const before = await open("/owner/commerce-usage", owner({}), { signedIn: true });
  await before.page.getByText("Maple & Wick").first().waitFor();
  ok("before draft 77 the owner sees the page as it was", (await before.page.getByText("Give this store more room").count()) === 0);
  const { page, seen } = await open("/owner/commerce-usage", owner({ products_total: 510, products_live: 498, live_product_limit: 500, live_product_override: null, monthly_product_override: null }), { signedIn: true });
  await page.getByText("Give this store more room").click();
  await page.getByLabel(/Products shown in the store/).fill("2000");
  await page.getByRole("button", { name: "Save limits" }).click();
  await page.getByText("Saved.", { exact: true }).waitFor();
  ok("the owner can raise a store's limit, and an empty box keeps the plan's number", JSON.stringify(seen.calls.find((call) => call.name === "owner_set_store_limits")?.args) === JSON.stringify({ target_client_id: "c1", live_products: 2000, monthly_products: null }));
  await shot(page, "owner-limits");
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll big store browser checks passed.");
process.exit(failures ? 1 : 0);

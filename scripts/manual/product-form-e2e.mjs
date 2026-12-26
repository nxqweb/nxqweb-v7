// Browser check of changing a product customers can already see, against a PRETEND backend: with the database of today (it hides the product) and with migration 351 (it stays visible).
// Run the app first (VITE_SUPABASE_URL=https://pretend.supabase.test VITE_SUPABASE_ANON_KEY=pretend npx vite --port 5199), then: node scripts/manual/product-form-e2e.mjs [folder for pictures]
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

const variant = (id, title, more = {}) => ({ id, title, sku: "", price: 8, inventory_quantity: 5, reserved_quantity: 1, incoming_quantity: 0, low_stock_threshold: 5, reorder_point: 5, inventory_location: "", inventory_policy: "deny", is_active: true, ...more });
const product = { id: "11111111-0000-4000-8000-000000000001", name: "Lavender soap", status: "active", product_type: "physical", base_price: 8, sku: null, featured: false, attributes: [],
  variants: [variant("aaaaaaaa-0000-4000-8000-000000000001", "Small"), variant("aaaaaaaa-0000-4000-8000-000000000002", "Gone", { is_active: false })] };

for (const [name, answer, words] of [["today", "draft", "hidden from your store now"], ["with migration 351", "active", "Customers see the change now."]]) {
  const { page, seen } = await open("/client/commerce/products", { get_my_commerce_catalog: () => ({ products: [product] }), save_my_commerce_product: () => ({ id: product.id, status: answer }) }, { signedIn: true });
  await page.getByText("Visible in your store").waitFor();
  await page.getByRole("button", { name: "Edit product" }).click();
  await page.getByRole("heading", { name: "Change product" }).waitFor();
  ok(`${name}: a switched-off choice is not in the form`, !(await page.locator("input").evaluateAll((all) => all.map((one) => one.value))).includes("Gone"));
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByText(words).waitFor();
  const sent = seen.calls.find((call) => call.name === "save_my_commerce_product").args.product_payload;
  ok(`${name}: the choice goes back with its id and the stock it showed`, sent.variants.length === 1 && sent.variants[0].id === product.variants[0].id && sent.variants[0].inventory_quantity_shown === 5);
  ok(`${name}: no errors on the page`, seen.errors.length === 0, seen.errors.join());
  await shot(page, `product-form-${answer}`);
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll product form browser checks passed");
process.exit(failures ? 1 : 0);

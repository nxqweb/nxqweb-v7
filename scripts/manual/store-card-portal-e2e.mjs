// Browser check of the client's side of card payments, against a PRETEND backend: connect Stripe, turn cards on and off, refund an order.
// Run the app first (VITE_SUPABASE_URL=https://pretend.supabase.test VITE_SUPABASE_ANON_KEY=pretend npx vite --port 5199), then: node scripts/manual/store-card-portal-e2e.mjs [folder for pictures]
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
const client = { id: "1d6f34f7", business_name: "Maple & Wick", status: "approved", billing_status: "active", billing_provider: "manual", monthly_price: 150, notes: "", auth_user_id: user.id, product_family_slug: "commerce", product_tier_key: "intelligence" };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
const browser = await chromium.launch();

async function open(path, rpc, fn, options = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce", ...options })).newPage();
  const seen = { calls: [], errors: [], asked: [] };
  page.on("pageerror", (error) => seen.errors.push(String(error)));
  page.on("dialog", (dialog) => { seen.asked.push(dialog.message()); void dialog.accept(); });
  await page.addInitScript(([s]) => { localStorage.setItem("sb-pretend-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); localStorage.setItem("nxq-guide-welcomed-v1", "1"); }, [session]);
  await page.route("**/auth/v1/**", (route) => json(route, route.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (route) => {
    const url = route.request().url();
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const name = /\/rpc\/([a-z_]+)/.exec(url)?.[1];
    if (name && !(name in rpc) && /^get_my_commerce_(orders_page|order_numbers|store_numbers)$/.test(name)) return json(route, { code: "PGRST202", message: "Could not find the function" }, 404); // only a draft has them: the page then asks the older way
    if (name) return json(route, name in rpc ? rpc[name]() : {});
    const row = url.includes("/clients") ? client : {};
    return json(route, (route.request().headers().accept || "").includes("pgrst.object") ? row : [row]);
  });
  await page.route("**/functions/v1/**", (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const body = JSON.parse(route.request().postData() || "{}");
    if (!route.request().url().includes("store-card-account")) return json(route, {});
    seen.calls.push(body);
    return json(route, fn(body));
  });
  await page.route("https://accounts.stripe.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Pretend Stripe</title>" }));
  await page.goto(base + path, { waitUntil: "networkidle" });
  return { page, seen };
}
const picture = async (page, target, name) => { if (out) { await target.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${out}/${name}.png` }); } };
const settings = (card) => ({ store_name: "Maple & Wick", store_slug: "maple", status: "draft", stripe_payment_link: "", paypal_url: "", venmo_url: "", payment_note: "", public_url: "/store/maple", products: [{ id: "p1", name: "Vanilla candle", status: "active", base_price: 18 }], ...(card ? { card_checkout: card } : {}) });
const common = { get_my_store_order_mode: () => ({ order_mode: "online", supported_modes: ["online", "email"] }), get_my_store_profile: () => ({ about: "", contact_email: "", contact_phone: "", hours: "" }), get_public_store_accounts_status: () => ({ accounts_enabled: false }) };

await Promise.all([
  (async () => {
    const { page } = await open("/client/commerce/live", { ...common, get_my_stripe_ready_storefront_settings: () => settings(null) }, () => ({ ok: false, reason: "off" }));
    ok("without migration 325 the page loads and says nothing about cards", (await page.getByLabel("Store name").count()) === 1 && (await page.locator("[data-testid=store-card-payments]").count()) === 0);
  })(),
  (async () => {
    const { page, seen } = await open("/client/commerce/live", { ...common, get_my_stripe_ready_storefront_settings: () => settings({ account: "none", on: false, live: false }) }, () => ({ ok: true, status: "onboarding", on: true, live: true, url: "https://accounts.stripe.com/pretend" }));
    const card = page.locator("[data-testid=store-card-payments]");
    ok("a new store is offered to connect Stripe", /Take card payments/.test(await card.innerText()));
    await picture(page, card, "7-connect-stripe");
    await card.getByRole("button", { name: /Connect Stripe/ }).click();
    await page.waitForURL("https://accounts.stripe.com/**");
    ok("the button goes to Stripe's own page", seen.calls.length === 1 && seen.calls[0].action === "connect");
  })(),
  (async () => {
    const state = { account: "onboarding", on: true, live: true };
    const { page, seen } = await open("/client/commerce/live?stripe=done", { ...common, get_my_stripe_ready_storefront_settings: () => settings({ ...state }) }, (body) => {
      if (body.action === "refresh") state.account = "ready";
      if (body.action === "switch") state.on = body.on;
      return { ok: true, status: state.account, on: state.on, live: true };
    });
    const card = page.locator("[data-testid=store-card-payments][data-status=ready]");
    await card.waitFor();
    ok("coming back asks Stripe how the account stands, then shows ready", seen.calls[0]?.action === "refresh" && !page.url().includes("stripe="));
    await picture(page, card, "8-cards-ready");
    await card.locator("button[aria-pressed]").click();
    await card.locator("button[aria-pressed=false]").waitFor();
    ok("turning cards off warns first, and says so when it is the only way to pay", seen.asked.length === 1 && /only way to pay you/.test(seen.asked[0]) && seen.calls.at(-1).on === false);
    ok("no page errors on the store settings", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
  (async () => {
    let refunded = 0;
    const order = () => ({ id: "o1", order_number: "MW-7F3A21", customer_name: "Sam Shopper", customer_email: "sam@example.com", currency: "USD", subtotal: 56, shipping_total: 5, tax_total: 0, total: 61, grand_total: 61, status: "pending", payment_status: refunded ? (refunded >= 61 ? "refunded" : "partially_refunded") : "paid", fulfillment_status: "unfulfilled", tracking_number: "", fulfillment_note: "", placed_at: "2026-12-21T18:00:00Z", is_test: false, items: [{ id: "i1", product_name: "Clay mug", variant_title: "Default", sku: "", quantity: 2, unit_price: 28, line_total: 56 }], events: [] });
    const extra = () => ({ payment_provider: "stripe_checkout", metadata: { card_payment: { status: "paid", refunded } }, shipping_address: { address: "1 Main St, Springfield" } });
    const { page, seen } = await open("/client/commerce/orders", { get_my_commerce_orders: () => ({ summary: { orders: 1, new_orders: 1, open_orders: 1, completed_orders: 0 }, orders: [order()] }) }, (body) => { refunded += body.amount_minor === null ? 61 : body.amount_minor / 100; return { ok: true, full: refunded >= 61 }; });
    await page.route("**/rest/v1/commerce_orders**", (route) => json(route, [{ ...order(), ...extra() }]));
    await page.getByRole("button", { name: /Refresh/ }).first().click();
    await page.getByRole("button", { name: "Open order details" }).click();
    const box = page.locator("[data-testid=order-refund]");
    await box.waitFor();
    ok("a card order says it is paid and has no confirm-by-hand button", /Paid by card/.test(await page.locator("[data-testid=order-card-note]").innerText()) && (await page.getByRole("button", { name: /Confirm payment received/ }).count()) === 0);
    await box.locator("input").fill("99");
    await box.getByRole("button", { name: "Refund" }).click();
    ok("more than the order cannot be sent back", /most you can refund/.test(await box.innerText()) && seen.calls.length === 0);
    await box.locator("input").fill("12.50");
    await picture(page, box, "9-refund");
    await box.getByRole("button", { name: "Refund" }).click();
    await page.getByText(/on its way back/).waitFor();
    ok("a part refund asks first and sends the exact amount", seen.asked.length === 1 && /cannot be undone/.test(seen.asked[0]) && seen.calls[0].amount_minor === 1250);
    ok("the order then shows what was refunded", /\$12\.50 refunded/.test(await page.locator("[data-testid=order-card-note]").innerText()));
    ok("no page errors on the orders page", seen.errors.length === 0, seen.errors.join(" | "));
  })(),
]);
await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nAll portal card checks passed.");
process.exit(failures ? 1 : 0);

// Look at the REAL portal tabs and the Account page against a MOCKED Supabase: three kinds of client, on a computer and a phone.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/portal-tabs-e2e.mjs
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
const product = (slug, status = "active") => ({ product: slug, name: slug, tier: "growth", status, usable: status === "active" });
const people = {
  everything: { products: [product("business"), product("commerce"), product("booking")], tabs: ["Home", "Website", "Store", "Booking", "Shield", "Account"], family: "business", billing: "active" },
  website: { products: [product("business")], tabs: ["Home", "Website", "Shield", "Account"], family: "business", billing: "not_configured" },
  most: { products: [product("business"), product("commerce"), product("booking"), product("membership")], tabs: ["Home", "Website", "Store", "Booking", "Members", "Shield", "Account"], family: "business", billing: "past_due" },
  store: { products: [product("commerce")], tabs: ["Home", "Store", "Shield", "Account"], family: "commerce", billing: "active" },
};
async function open(browser, who, width, { theme = "dark", down = [] } = {}) {
  const person = people[who];
  const user = { id: `00000000-0000-0000-0000-00000000000${Object.keys(people).indexOf(who) + 1}`, aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
  const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(([s, look]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-look", look); }, [session, theme]);
  await page.route("**/auth/v1/**", (r) => json(r, r.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (r) => {
    const url = r.request().url(); const one = /pgrst\.object/.test(r.request().headers().accept || "");
    const row = (value) => json(r, one ? value : [value]);
    if (r.request().method() === "OPTIONS") return json(r, {});
    if (down.some((name) => url.includes(name))) return json(r, { message: "down" }, 500);
    if (url.includes("/rpc/list_my_products")) return json(r, person.products);
    if (url.includes("/rpc/current_client_operational_health")) return json(r, { nxq_id: "TER-104-882", production_url: who === "everything" ? "https://maplestreet.example" : null, recent_checks: [], open_alerts: 0 });
    if (url.includes("/rpc/current_client_payment_receipts") || url.includes("/rpc/current_client_payment_options")) return json(r, { code: "PGRST202", message: "not there yet" }, 404);
    if (url.includes("/rpc/current_client_value_history")) return json(r, { payments: person.billing === "active" ? [{ id: "p2", provider: "manual", status: "active", amount: 100, currency: "USD", recorded_at: "2026-12-01T18:00:00Z" }, { id: "p1", provider: "manual", status: "active", amount: 100, currency: "USD", recorded_at: "2026-11-01T18:00:00Z" }] : [] });
    if (url.includes("/rpc/get_commerce_usage_summary")) return json(r, { products_used: 12, monthly_product_limit: 75, images_used: 41, monthly_image_limit: 300, resets_at: "2027-01-01T00:00:00Z" });
    if (url.includes("/rpc/current_client_domain_page")) return json(r, []);
    if (url.includes("/product_families")) return row({ slug: person.family, name: "Terium" });
    if (url.includes("/product_family_tiers")) return row({ tier_key: "growth", name: "Growth" });
    if (url.includes("/clients")) { const c = { id: "c1", business_name: "Maple Street Bakery", contact_name: "Ana Example", contact_email: "hello@maplestreet.example", contact_phone: "(555) 010-1234", client_code: "C-0042", created_at: "2026-10-15T12:00:00Z", billing_status: person.billing, billing_due_at: person.billing === "active" ? "2027-01-01T18:00:00Z" : null, monthly_price: 100, paused_at: null, cancelled_at: null, product_family_id: "f1", product_tier_id: "t1", status: "approved" }; return json(r, one ? c : [c]); }
    return json(r, one ? null : []);
  });
  return { page, errors };
}
const tabNames = (page) => page.locator(".portal-tabs a:visible").allInnerTexts().then((all) => all.map((t) => t.trim()));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const browser = await chromium.launch();
await Promise.all(Object.keys(people).map(async (who) => {
  for (const [size, width] of [["computer", 1280], ["laptop", 1000], ["small laptop", 900], ["phone", 360]]) {
    const { page, errors } = await open(browser, who, width);
    await page.goto(`${base}/client/account`);
    await page.getByTestId("account-plan").waitFor({ timeout: 25000 });
    const names = await tabNames(page); const want = people[who].tabs;
    if (size !== "phone") ok(`${who}, ${size}: exactly the tabs this client has`, names.join() === want.join(), names.join());
    else ok(`${who}, phone: at most four tabs, Account among them`, names.length <= 4 && names.includes("Account"), names.join());
    ok(`${who}, ${size}: Account is the open tab, with its own pages under it`, (await page.locator('.portal-tabs [aria-current="page"]').innerText()).trim() === "Account" && (await page.getByTestId("portal-pages").locator("a").count()) === 6);
    ok(`${who}, ${size}: nothing runs off the side`, (await sideways(page)) <= 0, String(await sideways(page)));
    const inBar = await page.evaluate(() => { const tabs = document.querySelector(".portal-tabs"); const actions = document.querySelector("#portal-bar-actions"); if (getComputedStyle(tabs).position === "fixed") return true; const a = tabs.getBoundingClientRect(); const b = actions.getBoundingClientRect(); return b.width === 0 || (a.right <= b.left + 1 && b.right <= innerWidth && tabs.scrollWidth <= tabs.clientWidth + 1); });
    ok(`${who}, ${size}: the tabs and the helper buttons do not touch`, inBar);
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/account-${who}-${size}.png`, fullPage: size !== "laptop" });
    if (who === "everything") {
      await page.goto(`${base}/client/business`);
      await page.getByTestId("portal-pages").waitFor();
      ok(`${size}: the Website tab opens with its own pages`, /Leads[\s\S]*Domain[\s\S]*More pages/.test(await page.getByTestId("portal-pages").innerText()));
      if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/website-tab-${size}.png` });
      if (size === "phone") {
        await page.getByTestId("portal-more-open").click();
        const more = await page.locator(".portal-more-tabs").innerText();
        ok("phone: the tabs that do not fit are at the top of More", /Shield/.test(more) && /Account/.test(more), more);
        if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/more-phone.png` });
      }
    }
    ok(`${who}, ${size}: no page errors`, errors.length === 0, errors.join());
    await page.context().close();
  }
}));
{
  const { page } = await open(browser, "website", 1280, { theme: "light", down: ["current_client_value_history", "list_my_products"] });
  await page.goto(`${base}/client/account`); await page.getByTestId("account-plan").waitFor({ timeout: 25000 });
  const text = await page.locator("main").innerText();
  ok("parts that cannot be read say so, the rest still shows", /payments could not be loaded/.test(text) && /list could not be loaded/.test(text) && /Growth/.test(text) && /Not started yet/.test(text));
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/account-light-down.png`, fullPage: true });
}
await browser.close();
process.exit(failures ? 1 : 0);

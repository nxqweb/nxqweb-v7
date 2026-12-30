// Look at staff logins in a real browser against a MOCKED Supabase: the Team page, joining by link, and the portal of all five roles on a computer and a phone. No network, no real login.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/staff-logins-e2e.mjs
// The switch in src/lib/staffConfig.ts stays off in the code; this check turns it on only inside its own browser. The pretend database keeps to the lists in draft 76, so a page that asks for more is refused here as it would be there.
import fs from "node:fs";
import { createRequire } from "node:module";
import { WAITING_FOR_DRAFT } from "../lib/waiting-for-draft.mjs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199"; const out = process.env.OUT; if (out) fs.mkdirSync(out, { recursive: true });
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });

const file = fs.readdirSync("supabase/migrations").find((name) => /_staff_logins\.sql$/.test(name));
const sql = fs.readFileSync(file ? `supabase/migrations/${file}` : "docs/drafts/migrations/76_staff_logins.sql", "utf8");
const block = (table) => sql.slice(sql.indexOf(`insert into public.${table}`)).split(";")[0];
const roles = {}; for (const [, role, area, level] of block("client_staff_roles").matchAll(/\('(\w+)', '(\w+)', '(see|change)'\)/g)) (roles[role] ??= {})[area] = level;
const actions = Object.fromEntries([...block("client_staff_actions").matchAll(/\('(\w+)', '(\w+)', '(see|change)'/g)].map((m) => [m[1], { area: m[2], level: m[3] }]));

// Asked first and refused until their draft is applied; the page then asks the older function.
const waiting = new Set(WAITING_FOR_DRAFT["src/lib/orderPages.ts"] ?? []);
const soon = (hours) => new Date(Date.now() + hours * 3600_000).toISOString();
const product = (id, name, status, price) => ({ id, name, status, product_type: "physical", base_price: price, sku: null, featured: false, attributes: [], variants: [{ id: `v-${id}`, title: "Default", sku: "", price, inventory_quantity: 14, reserved_quantity: 2, incoming_quantity: 0, low_stock_threshold: 5, reorder_point: 5, inventory_location: "", inventory_policy: "deny" }] });
const order = (id, number, extra = {}) => ({ id, order_number: number, customer_name: "Ana Example", customer_email: "ana@customer.example", currency: "USD", subtotal: 48, total: 48, payment_status: "pending", fulfillment_status: "new", tracking_number: null, fulfillment_note: null, is_test: false, placed_at: soon(-5), updated_at: soon(-5), items: [{ id: `i-${id}`, product_name: "Cedar candle", variant_title: "Default", sku: null, quantity: 2, unit_price: 24, line_total: 48 }], events: [], ...extra });
const world = () => ({
  products: [product("p1", "Cedar candle", "active", 24), product("p2", "Sea salt soap", "draft", 9)],
  team: { seats: 5, require_two_step: false, members: [{ id: "m1", name: "Riley", email: "riley@maple.example", role: "orders", status: "active", since: soon(-900), two_step: true }], invites: [], activity: [{ id: 2, who: "Riley", what: "Updated an order", about: "ORD-1042", at: soon(-3) }, { id: 1, who: "Riley", what: "Changed the stock", about: "Cedar candle", at: soon(-30) }] },
  orders: [order("o1", "ORD-1042"), order("o2", "ORD-1041", { payment_status: "paid" })],
});
function business(w, name, args) {
  if (name === "get_my_commerce_orders") return { summary: { orders: 2, new_orders: 2, open_orders: 2, completed_orders: 0 }, orders: w.orders };
  if (name === "update_my_commerce_order") { w.orders[0].fulfillment_status = args.next_fulfillment_status; return { ok: true }; }
  if (name === "get_my_commerce_request_settings") return { enabled: true, allow_guest_requests: true, allow_image_uploads: true, max_images_per_request: 3, max_image_size_mb: 8, allowed_request_types: ["custom_product"], custom_instructions: "", confirmation_message: "", notification_email: "", response_time_text: "" };
  if (name === "list_my_commerce_customer_requests") return [{ id: "r1", request_type: "custom_product", customer_name: "Lee Example", customer_email: "lee@customer.example", preferred_contact_method: "email", product_name: "Wedding candles", description: "Forty small ones, please.", status: "new", client_note: "", created_at: soon(-20), reference_images: [{ client_file_id: "f1", file_name: "idea.jpg", scan_status: "clean", quarantine_status: "released" }] }];
  if (name === "get_my_commerce_catalog") return { storefront: { inventory_tracking_enabled: true }, summary: { products: 38, draft_products: 3, low_stock_variants: 4, out_of_stock_variants: 1 }, products: w.products };
  if (name === "set_my_commerce_product_live") { w.products.find((p) => p.id === args.product_uuid).status = args.make_active ? "active" : "draft"; return { ok: true }; }
  if (name === "get_my_commerce_categories") return [{ id: "c1", parent_category_id: null, name: "Candles", description: "", sort_order: 0, is_visible: true, product_count: 1 }];
  if (name === "get_my_commerce_inventory") return { summary: { variants: 2, available_units: 24, low_stock: 0, needs_reorder: 0 }, items: w.products.map((p) => ({ product_id: p.id, product_name: p.name, variant_id: `v-${p.id}`, variant_title: "Default", sku: null, on_hand: 14, reserved: 2, incoming: 0, available: 12, low_stock_threshold: 5, reorder_point: 5, inventory_location: null, inventory_policy: "deny", is_low_stock: false, needs_reorder: false })) };
  if (name === "get_my_commerce_product_images") return { client_id: "c1", product_id: args.product_uuid, image_urls: [] };
  if (name === "list_my_store_photos") return [];
  if (name === "get_my_booking_setup") return { available: true, has_workspace: true, status: "active", public_slug: "maple", public_enabled: true, new_requests: 1, display_name: "Maple Street", intro: "", timezone: "America/Los_Angeles", minimum_lead_minutes: 120, maximum_advance_days: 90, cancellation_policy: "", services: [{ service_key: "tasting", name: "Tasting", duration_minutes: 45, active: true }], hours: [{ weekday: 1, start: "09:00", end: "17:00" }] };
  if (name === "get_my_booking_customer_emails") return { on: true, working: true };
  if (name === "list_my_booking_requests") return [{ id: "b1", request_code: "B-77", status: "requested", service_name: "Tasting", requested_start_at: soon(26), timezone: "America/Los_Angeles", contact_name: "Noor Example", contact_email: "noor@customer.example", contact_phone: "(555) 010-2222", notes: "", owner_note: "", created_at: soon(-2) }];
  if (name === "current_client_leads_page") return { rows: [{ id: "l1", lead_code: "L-31", status: "new", urgency: "normal", service_key: "catering", contact_name: "Kai Example", contact_email: "kai@customer.example", contact_phone: "(555) 010-3333", message: "Do you cater on Sundays?", lead_score: 60, created_at: soon(-8) }], has_more: false, next_offset: 1 };
  return { ok: true };
}
const tableRows = { commerce_orders: () => [], booking_confirmed_appointments: () => [{ id: "a1", request_id: null, starts_at: soon(1), ends_at: soon(2) }, { id: "a2", request_id: null, starts_at: soon(49), ends_at: soon(50) }, { id: "a3", request_id: null, starts_at: soon(51), ends_at: soon(52) }], client_improvement_recommendations: () => [{ id: "x", category: "speed", priority: "normal", title: "Smaller photos", summary: "The start page loads faster with smaller photos.", status: "open", auto_safe: true, created_at: soon(-50) }], website_maintenance_plans: () => [], website_monthly_reports: () => [] };
const tableArea = { commerce_orders: "orders", booking_confirmed_appointments: "bookings", client_improvement_recommendations: "reports", website_maintenance_plans: "reports", website_monthly_reports: "reports" };

async function open(browser, { who = "main", role = "manager", width = 1280, on = true, signedIn = true, mark = true, access = {}, invited = "" } = {}) {
  const w = world(); const seen = { direct: [], refused: [], functions: [], signup: null, did: [] }; let member = who === "staff"; let team = role;
  const user = { id: who === "main" ? "00000000-0000-4000-8000-000000000001" : "00000000-0000-4000-8000-000000000002", aud: "authenticated", role: "authenticated", email: who === "main" ? "hello@maple.example" : "sam@maple.example", app_metadata: {}, user_metadata: {}, factors: [], created_at: soon(-999) };
  const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] });
  context.setDefaultTimeout(12000); const page = await context.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(([s, id]) => { if (sessionStorage.getItem("set")) return; sessionStorage.setItem("set", "1"); if (s) localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); if (id) localStorage.setItem("nxq-staff-login", id); }, [signedIn ? session : null, who === "staff" && mark ? user.id : ""]);
  if (on) await page.route("**/src/lib/staffConfig.ts*", async (r) => { const real = await r.fetch(); const text = await real.text(); if (!text.includes("staffLoginsOn = false")) throw new Error("The switch was not found"); await r.fulfill({ response: real, body: text.replace("staffLoginsOn = false", "staffLoginsOn = true") }); });
  await page.route("https://mock.supabase.co/**", (r) => {
    const url = new URL(r.request().url()); const one = /pgrst\.object/.test(r.request().headers().accept || ""); const body = () => { try { return r.request().postDataJSON() ?? {}; } catch { return {}; } };
    if (r.request().method() === "OPTIONS") return json(r, {});
    if (url.pathname.includes("/auth/v1/")) {
      if (url.pathname.endsWith("/signup")) { seen.signup = body(); return json(r, { ...user, identities: [] }); }
      if (url.pathname.endsWith("/token")) return json(r, session);
      return json(r, url.pathname.endsWith("/user") ? user : {});
    }
    if (url.pathname.includes("/functions/v1/")) { seen.functions.push(url.pathname); return json(r, {}); }
    const rpc = url.pathname.match(/\/rpc\/(\w+)/)?.[1]; const args = body();
    if (rpc === "my_staff_access") return json(r, member ? { paused: false, client_id: "c1", business_name: "Maple Street Bakery", name: "Sam", role: team, needs_two_step: false, areas: roles[team], parts: { store: true, booking: true, website: true }, ...access } : null);
    if (rpc === "accept_staff_invite") { if (args.target_code !== invited) return json(r, { code: "P0001", message: "This invitation was made for another email address." }, 400); member = true; return json(r, { business_name: "Maple Street Bakery" }); }
    if (rpc === "staff_leave") { member = false; return json(r, true); }
    if (rpc === "staff_do") {
      const rule = actions[args.action]; const has = rule && roles[team][rule.area];
      if (!rule || !has || (rule.level === "change" && has !== "change")) { if (!waiting.has(args.action)) seen.refused.push(args.action); return json(r, { code: "42501", message: "Your role cannot do this.", hint: "staff_not_allowed" }, 403); }
      seen.did.push(args.action); return json(r, business(w, args.action, args.details));
    }
    if (rpc) {
      if (who === "staff") { seen.direct.push(rpc); return json(r, { code: "P0001", message: "Client workspace not found." }, 400); }
      if (rpc === "client_team") return json(r, w.team);
      if (rpc === "client_invite_staff") { if (w.team.members.some((m) => m.email === args.target_email)) return json(r, { code: "P0001", message: "This person is already on your team." }, 400); w.team.invites.push({ id: "i1", name: args.target_name, email: args.target_email, role: args.target_role, expires_at: soon(168) }); return json(r, { code: "a".repeat(64), expires_at: soon(168) }); }
      if (rpc === "client_cancel_staff_invite") { w.team.invites = []; return json(r, true); }
      if (rpc === "client_change_staff") { const m = w.team.members[0]; if (args.target_role) m.role = args.target_role; if (args.target_paused !== null) m.status = args.target_paused ? "suspended" : "active"; return json(r, true); }
      if (rpc === "client_remove_staff") { w.team.members = []; return json(r, true); }
      if (rpc === "client_set_staff_two_step") { w.team.require_two_step = args.target_on; return json(r, args.target_on); }
      if (rpc === "list_my_products") return json(r, ["business", "commerce", "booking"].map((slug) => ({ product: slug, name: slug, tier: "growth", status: "active", usable: true })));
      return json(r, null);
    }
    const table = url.pathname.split("/").pop();
    if (who === "staff" && table in tableRows) return json(r, roles[team][tableArea[table]] ? (one ? tableRows[table]()[0] ?? null : tableRows[table]()) : []);
    if (who === "main" && table === "clients") return json(r, one ? { id: "c1", business_name: "Maple Street Bakery" } : [{ id: "c1", business_name: "Maple Street Bakery" }]);
    return one ? r.fulfill({ status: 406, headers, contentType: "application/json", body: JSON.stringify({ code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" }) }) : json(r, []);
  });
  return { page, seen, errors, context };
}
const shot = async (page, name) => { if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); };
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const settle = async (page) => { await page.locator(".empty-state", { hasText: /^Loading/ }).first().waitFor({ state: "detached", timeout: 20000 }).catch(() => undefined); await page.waitForTimeout(150); };
const button = (page, name) => page.getByRole("button", { name, exact: true });
// Words of buttons that belong to the main account alone.
const mainOnly = /practice order|test request|edit settings|refund|delete|turn page (on|off)|save page settings|add service|save opening hours|set up booking|open store|close store|view picture/i;
const changing = /^(save|confirm|decline|mark |i'm on it|apply|edit|upload|cancel appointment|show |hide (?!order details))/i;

const parts = {
  async team(browser) {
    const { page, seen, errors, context } = await open(browser);
    await page.goto(`${base}/client/team`); await page.getByTestId("team-people").waitFor({ timeout: 25000 });
    ok("team: seats in use are told", /1 of 5 staff logins/.test(await page.getByTestId("team-seats").innerText()));
    ok("team: the page sits in the Account tab", (await page.getByTestId("portal-pages").getByText("Team", { exact: true }).getAttribute("aria-current")) === "page");
    await page.getByLabel("Name", { exact: true }).fill("Riley"); await page.getByLabel("Email", { exact: true }).fill("riley@maple.example"); await button(page, "Make an invitation link").click();
    ok("team: the database's reason is shown", (await page.getByRole("alert").innerText()).includes("already on your team"));
    await page.getByLabel("Name", { exact: true }).fill("Sam"); await page.getByLabel("Email", { exact: true }).fill("sam@maple.example"); await page.getByRole("radio", { name: /^Products/ }).check(); await button(page, "Make an invitation link").click();
    await page.getByTestId("team-fresh").waitFor();
    ok("team: the link goes to the join page with the code behind the #", (await page.getByLabel("Invitation link").inputValue()) === `${base}/portal/join#invite=${"a".repeat(64)}`);
    await button(page, "Copy link").click(); ok("team: the link can be copied", (await page.evaluate(() => navigator.clipboard.readText())).includes("#invite="));
    ok("team: the invited person is in the list", /Sam[\s\S]*Products · invited/.test(await page.getByTestId("team-invite").innerText()));
    await shot(page, "team-computer");
    await page.getByLabel("Role of Riley").selectOption("manager"); await page.getByRole("status").getByText("Riley is now: Manager.").waitFor();
    await button(page, "Pause Riley").click(); await page.getByText("Riley (paused)").waitFor(); await button(page, "Let in again Riley").click(); await page.getByText("Riley can work again.").waitFor();
    await button(page, "Ask everybody for it").click(); await page.getByText("Everybody on your team needs two-step login now.").waitFor();
    await button(page, "Remove Riley").click(); ok("team: removing asks first", await button(page, "Yes, remove").isVisible()); await button(page, "Yes, remove").click(); await page.getByText("Riley is not on your team any more.").waitFor();
    await button(page, "Take back the invitation for Sam").click(); await page.getByText("Only you so far.").waitFor(); ok("team: taking back also hides the link", !(await page.getByTestId("team-fresh").isVisible()));
    ok("team: the main account never uses the staff door", seen.did.length === 0 && errors.length === 0, errors.join()); await context.close();
    const phone = await open(browser, { width: 360 }); await phone.page.goto(`${base}/client/team`); await phone.page.getByTestId("team-people").waitFor({ timeout: 25000 });
    ok("team, phone: nothing runs off the side", (await sideways(phone.page)) <= 0); await shot(phone.page, "team-phone"); await phone.context.close();
    const off = await open(browser, { on: false }); await off.page.goto(`${base}/client/team`); await off.page.getByTestId("team-off").waitFor({ timeout: 25000 });
    ok("switched off: the page says so and the menu does not name it", (await off.page.locator(".portal-pages, .portal-more").getByText("Team", { exact: true }).count()) === 0);
    await off.page.goto(`${base}/portal/join#invite=${"b".repeat(64)}`); await off.page.getByTestId("join-no-code").waitFor(); ok("switched off: an invitation link does nothing", true); await off.context.close();
  },
  async join(browser) {
    const code = "c".repeat(64);
    const { page, seen, errors, context } = await open(browser, { who: "new", signedIn: false, invited: code });
    await page.goto(`${base}/portal/join#invite=${code}`); await page.locator("#join-email").waitFor({ timeout: 25000 });
    ok("join: the code leaves the address", !page.url().includes("invite")); await shot(page, "join-computer");
    await page.locator("#join-email").fill("sam@maple.example"); await page.locator("#join-password").fill("short"); await button(page, "Create my login").click();
    ok("join: a short password is refused", !(await page.locator("#join-password").evaluate((box) => box.validity.valid)) && seen.signup === null);
    await page.locator("#join-password").fill("a-long-password"); await button(page, "Create my login").click(); await page.waitForURL("**/portal/check-email");
    ok("join: the new login names no business", seen.signup !== null && !JSON.stringify(seen.signup).includes("business"), JSON.stringify(seen.signup));
    await page.goto(`${base}/portal/login`); await page.locator("#email").fill("sam@maple.example"); await page.locator("#password").fill("a-long-password"); await button(page, "Log in to portal").click();
    await page.getByTestId("staff-home").waitFor({ timeout: 25000 }); ok("join: logging in uses the invitation and opens the team's portal", /, Sam$/.test(await page.locator("h1").innerText()) && (await page.locator(".staff-bar-name").innerText()) === "Maple Street Bakery" && errors.length === 0, errors.join());
    ok("join: the invitation is forgotten afterwards", (await page.evaluate(() => localStorage.getItem("nxq-staff-invite"))) === null); await context.close();
    const wrong = await open(browser, { who: "new", invited: code }); await wrong.page.goto(`${base}/portal/join#invite=${"d".repeat(64)}`); await button(wrong.page, "Accept the invitation").click();
    ok("join: somebody else's invitation says why", /another email address/.test(await wrong.page.getByRole("alert").innerText())); await wrong.context.close();
    const stranger = await open(browser, { who: "new", signedIn: false }); await stranger.page.goto(`${base}/portal/login`); await stranger.page.locator("#email").fill("x@y.example"); await stranger.page.locator("#password").fill("a-long-password"); await button(stranger.page, "Log in to portal").click();
    ok("join: a login without an invitation stays outside", /not linked/.test(await stranger.page.getByRole("alert").innerText())); await stranger.context.close();
  },
  async states(browser) {
    for (const [name, access, words] of [["paused", { paused: true }, "Your access is paused"], ["two-step", { needs_two_step: true }, "One more step"]]) {
      const { page, seen, context } = await open(browser, { who: "staff", access }); await page.goto(`${base}/client/commerce/orders`); await page.getByTestId("staff-message").waitFor({ timeout: 25000 });
      ok(`${name}: nothing of the business opens`, (await page.locator("h1").first().innerText()) === words && seen.did.length === 0 && (await page.locator(".portal-tabs").count()) === 0); await shot(page, `staff-${name}`); await context.close();
    }
    const { page, seen, context } = await open(browser, { who: "staff", role: "orders" }); await page.goto(`${base}/client`); await page.getByTestId("staff-home").waitFor({ timeout: 25000 });
    for (const href of ["/client/billing", "/client/team", "/client/settings", "/client/files", "/client/commerce", "/client/commerce/setup", "/client/commerce/categories/x", "/client/business"]) { await page.goto(`${base}${href}`); await page.waitForURL(`${base}/client`, { timeout: 15000 }).catch(() => undefined); ok(`closed page ${href} leads back to the start page`, page.url() === `${base}/client`, page.url()); }
    await page.goto(`${base}/client/commerce/orders`); await button(page, "Open order details").first().click(); await page.getByLabel("Fulfillment status").selectOption("processing"); await button(page, "Save order update").click();
    await page.getByText("ORD-1042 updated").waitFor(); ok("orders: an update goes through the door", seen.did.includes("update_my_commerce_order"));
    ok("orders: this role cannot choose Refunded or confirm money", !(await page.getByLabel("Fulfillment status").first().innerText()).includes("Refunded") && (await page.getByText(/Confirm payment/).count()) === 0);
    await page.goto(`${base}/client`); await button(page, "Leave this team").click(); await button(page, "Yes, leave").click(); await page.waitForURL("**/portal/login"); ok("leaving the team logs out", (await page.evaluate(() => localStorage.getItem("nxq-staff-login"))) === null); await context.close();
    const swapped = await open(browser, { who: "staff", mark: false }); await swapped.page.goto(`${base}/portal/login`); await swapped.page.evaluate(() => localStorage.setItem("nxq-staff-login", "somebody-else")); await swapped.page.goto(`${base}/client`); const gone = await swapped.page.waitForFunction(() => localStorage.getItem("nxq-staff-login") === null).then(() => true, () => false);
    ok("a mark of somebody else is dropped", gone); await swapped.context.close();
  },
};
for (const role of Object.keys(roles)) parts[role] = async (browser) => {
  for (const [size, width] of [["computer", 1280], ["phone", 360]]) {
    const { page, seen, errors, context } = await open(browser, { who: "staff", role, width });
    await page.goto(`${base}/client`); await page.getByTestId("staff-home").waitFor({ timeout: 25000 }); await settle(page);
    await page.getByTestId("staff-tiles").waitFor();
    ok(`${role}, ${size}: start page fits`, (await sideways(page)) <= 0);
    const home = await page.locator("main").innerText();
    ok(`${role}, ${size}: the start page shows today's numbers of this role only`, /Appointments today/.test(home) === Boolean(roles[role].bookings) && /New orders today/.test(home) === Boolean(roles[role].orders) && /Sold out/.test(home) === Boolean(roles[role].products) && /New leads/.test(home) === Boolean(roles[role].leads), home.slice(0, 300));
    ok(`${role}, ${size}: no money earned, plan or settings on it`, !/\$|revenue|earned|upgrade|your plan/i.test(home) && !/could not load/i.test(home)); await shot(page, `staff-${role}-${size}`);
    const hrefs = await page.locator(".staff-card").evaluateAll((all) => all.map((a) => a.getAttribute("href")));
    for (const href of hrefs) {
      await page.goto(`${base}${href}`); await page.locator("h1").first().waitFor({ timeout: 25000 }); await settle(page);
      while (await button(page, "Open order details").count()) await button(page, "Open order details").first().click();
      const problems = await page.locator(".auth-error").allInnerTexts(); const buttons = (await page.locator("main button, main a.icon-btn, main a.wide-btn").allInnerTexts()).map((t) => t.trim());
      ok(`${role}, ${size}, ${href}: loads without an error`, problems.length === 0 && page.url() === `${base}${href}`, problems.join());
      ok(`${role}, ${size}, ${href}: no button of the main account`, !buttons.some((t) => mainOnly.test(t)), buttons.filter((t) => mainOnly.test(t)).join());
      if (role === "viewer") ok(`${role}, ${size}, ${href}: no button that changes anything`, !buttons.some((t) => changing.test(t)), buttons.filter((t) => changing.test(t)).join());
      ok(`${role}, ${size}, ${href}: nothing runs off the side`, (await sideways(page)) <= 0, String(await sideways(page)));
      if (role === "manager" || (role === "viewer" && size === "computer")) await shot(page, `page-${role}-${href.split("/").slice(2).join("-")}-${size}`);
    }
    if (hrefs.includes("/client/commerce/live")) {
      await page.goto(`${base}/client/commerce/live`); await button(page, "Show Sea salt soap").click(); await button(page, "Yes, show it").click(); await page.getByText("Sea salt soap is now visible in the store.").waitFor(); ok(`${role}, ${size}: showing a product works`, true);
    }
    ok(`${role}, ${size}: every call went through the door and none was refused`, seen.direct.length === 0 && seen.refused.length === 0 && seen.functions.length === 0 && seen.did.length > 0, JSON.stringify([seen.direct, seen.refused, seen.functions]));
    ok(`${role}, ${size}: no page broke`, errors.length === 0, errors.join()); await context.close();
  }
};
const wanted = process.argv.slice(2).filter((name) => parts[name]); const names = wanted.length ? wanted : Object.keys(parts);
const browser = await chromium.launch(); const line = [...names];
await Promise.all(Array.from({ length: 3 }, async () => { for (let name = line.shift(); name; name = line.shift()) { try { await parts[name](browser); } catch (error) { failures += 1; console.log(`FAIL  ${name} stopped: ${error.message.split("\n").slice(0, 3).join(" ")}`); } } }));
await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed."); process.exit(failures ? 1 : 0);

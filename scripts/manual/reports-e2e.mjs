// Scratch look at the REAL /client/business/reports route against a MOCKED Supabase: tiles, headline, month picker, phone width, light theme.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/reports-e2e.mjs
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const month = (back) => { const d = new Date(); return `${new Date(d.getFullYear(), d.getMonth() - back, 1).toLocaleDateString("en-CA").slice(0, 7)}-01`; };
const row = (report_month, performance_summary) => ({ report_month, status: "ready", generated_at: `${month(0)}T06:00:00Z`, delivered_at: null, health_summary: { total_checks: 42, completed_checks: 42, unresolved_checks: 0 }, performance_summary, recommendations: ["2 inquiries are still marked New. Open your Leads page and reply, then mark them as contacted."] });
const full = { generated_from_real_data: true, tracking: true, page_views: 1284, prev_page_views: 970, leads: 14, prev_leads: 9, urgent_leads: 2, value: {
  calls: { answered: 37, prev_answered: 41 }, call_taps: { count: 22, prev: 15 }, bookings: { requested: 18, prev_requested: 11, confirmed: 15, waiting: 1 },
  sales: { orders: 26, prev_orders: 19, totals: [{ currency: "USD", cents: 184250 }], prev_totals: [{ currency: "USD", cents: 131000 }] }, won: { count: 6, prev: 4 } } };
const older = { generated_from_real_data: true, tracking: false, leads: 1, prev_leads: 0, value: null };
// With the parked customer-value screen (docs/drafts/patches/39_report_customer_value.patch) applied, set ESTIMATE=1 to check it on a business without a store.
const service = { ...full, value: { ...full.value, sales: null } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (r, body) => r.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(body) });
const browser = await chromium.launch();
for (const [name, width, theme] of [["desktop", 1200, "dark"], ["phone", 360, "dark"], ["light", 1200, "light"]]) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)), session);
  await page.route("**/auth/v1/**", (r) => json(r, r.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (r) => json(r, r.request().url().includes("website_monthly_reports") ? [row(month(1), full), row(month(2), older)] : r.request().url().includes("website_maintenance_plans") ? { status: "active", monthly_report_enabled: true, next_monthly_report_at: `${month(-1)}T00:00:00Z` } : []));
  if (process.env.ESTIMATE) {
    let stored = null;
    await page.route("**/rest/v1/rpc/get_my_report_settings", (r) => json(r, { customer_value_cents: stored }));
    await page.route("**/rest/v1/rpc/save_my_report_settings", (r) => { if (r.request().method() === "POST") stored = r.request().postDataJSON().customer_value_cents_value; return json(r, { customer_value_cents: stored }); });
    await page.route("**/rest/v1/website_monthly_reports*", (r) => json(r, [row(month(1), service)]));
    await page.goto(`${base}/client/business/reports`);
    const box = page.getByTestId("report-value");
    const field = box.getByLabel(/one job or customer usually worth/);
    await field.waitFor({ timeout: 15000 });
    ok(`${name}: no number yet, so no estimate`, /18 booking requests/.test(await box.innerText()) && (await box.getByTestId("report-estimate").count()) === 0);
    await field.fill("lots"); await box.getByRole("button", { name: "Save" }).click();
    ok(`${name}: junk is refused in plain words`, /Type an amount from 1 to 100,000/.test(await box.innerText()) && stored === null);
    await field.fill("$200"); await box.getByRole("button", { name: "Save" }).click();
    await box.getByTestId("report-estimate").waitFor();
    ok(`${name}: the estimate appears and is labeled`, /brought in about \$3,000 of work/.test(await box.innerText()) && /Estimate: \$3,000\. 15 confirmed bookings × \$200/.test(await box.innerText()) && stored === 20000);
    ok(`${name}: nothing runs off the side`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
    if (theme === "light") await page.evaluate(() => { document.body.dataset.nxqTheme = "light"; });
    if (process.env.OUT) await box.screenshot({ path: `${process.env.OUT}/estimate-${name}.png` });
    await field.fill(""); await box.getByRole("button", { name: "Save" }).click();
    await box.getByText(/Removed\./).waitFor();
    ok(`${name}: clearing it removes the estimate`, stored === null && (await box.getByTestId("report-estimate").count()) === 0);
    ok(`${name}: no page errors`, errors.length === 0, errors.join());
    continue;
  }
  await page.goto(`${base}/client/business/reports`);
  const box = page.getByTestId("report-value");
  await box.waitFor({ timeout: 15000 });
  if (theme === "light") await page.evaluate(() => { document.body.dataset.nxqTheme = "light"; });
  ok(`${name}: headline shows the sales`, /brought in \$1,842\.50/.test(await box.innerText()));
  ok(`${name}: seven tiles`, (await box.locator(".nxq-value-tile").count()) === 7);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(`${name}: nothing runs off the side`, over <= 0, String(over));
  if (process.env.OUT) await box.screenshot({ path: `${process.env.OUT}/reports-${name}.png` });
  if (name === "desktop") {
    if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/reports-page.png`, fullPage: true });
    await box.getByRole("button").first().click();
    const text = await box.innerText();
    ok("picking an earlier month changes the numbers and says what could not be read", /1 inquiry/.test(text) && /could not be read/.test(text) && !/1,842/.test(text));
  }
  ok(`${name}: no page errors`, errors.length === 0, errors.join());
}
await browser.close();
process.exit(failures ? 1 : 0);

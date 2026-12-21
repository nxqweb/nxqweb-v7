// Scratch look at the REAL /client/shield tab (and the domain page) against a MOCKED Supabase: headline, list, checks, phone width, light theme.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/shield-e2e.mjs
// With the parked counts patch (docs/drafts/patches/40_shield_counts.patch) applied, set COUNTS=1.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const counts = Boolean(process.env.COUNTS);
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const ago = (hours) => new Date(Date.now() - hours * 3600e3).toISOString();
const rules = { content_security_policy: true, strict_transport_security: true, referrer_policy: true, x_content_type_options: true, permissions_policy: true };
const domain = { id: "d1", domain_name: "maplestreetbakery.com", automation_state: "connected", dns_status: "verified", ssl_status: "active", status: "active", created_at: ago(900) };
const overview = {
  since: ago(720), url: "https://maplestreetbakery.com", watching: true, open_alerts: 0, fixed: 1,
  totals: { passed: 86, trap: 31, too_many: 12, failed_check: 4 },
  stopped: [{ form: "contact", reason: "trap", tries: 14, first_at: ago(4), last_at: ago(3) }, { form: "booking", reason: "too_many", tries: 12, first_at: ago(27), last_at: ago(26) }, { form: "order", reason: "failed_check", tries: 1, first_at: ago(70), last_at: ago(70) }],
  uptime: { passed: 713, recovered: 3, failed: 1 }, restore_points: { count: 6, latest_at: ago(15) },
  latest: { uptime_check: { ok: true, at: ago(0.4) }, ssl_check: { ok: true, at: ago(8) }, security_scan: { ok: true, at: ago(8), headers: rules }, form_test: { ok: true, at: ago(8) } },
  domain: { name: domain.domain_name, automation_state: "connected", ssl_status: "active", checked_at: ago(8) },
};
const health = { production_url: overview.url, maintenance_status: "active", open_alerts: 0, recent_checks: [
  { task_type: "uptime_check", status: "completed", checked_at: ago(0.4), result: { healthy: true } }, { task_type: "ssl_check", status: "completed", checked_at: ago(8), result: { healthy: true } },
  { task_type: "security_scan", status: "completed", checked_at: ago(8), result: { healthy: true, security_headers: rules } }] };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const json = (r, body, extra = {}, status = 200) => r.fulfill({ status, contentType: "application/json", headers: { ...headers, ...extra }, body: JSON.stringify(body) });
const browser = await chromium.launch();
for (const [name, width, theme] of [["desktop", 1200, "dark"], ["phone", 360, "dark"], ["light", 1200, "light"]]) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = [], asked = [];
  let down = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript((s) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)), session);
  await page.route("**/auth/v1/**", (r) => json(r, r.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (r) => {
    const url = r.request().url();
    asked.push(url);
    if (r.request().method() === "OPTIONS") return json(r, {});
    if (down) return json(r, { message: "down" }, {}, 500);
    if (url.includes("/rpc/get_my_shield")) return json(r, overview);
    if (url.includes("/rpc/current_client_operational_health")) return json(r, health);
    if (url.includes("project_restore_points")) return json(r, [{ created_at: ago(15) }], { "content-range": "0-0/6" });
    if (url.includes("/rpc/current_client_domain_page")) return json(r, [domain]);
    if (url.includes("client_domains")) return json(r, /pgrst\.object/.test(r.request().headers().accept || "") ? domain : [domain]);
    return json(r, []);
  });
  await page.goto(`${base}/client/shield`);
  const summary = page.getByTestId("shield-summary");
  await summary.waitFor({ timeout: 20000 });
  if (theme === "light") await page.evaluate(() => { document.body.dataset.nxqTheme = "light"; });
  const text = await page.locator("main").innerText();
  if (counts) {
    ok(`${name}: the headline has the real count`, /we stopped 47 junk sends/.test(text));
    ok(`${name}: the list shows three stops in plain words`, (await page.getByTestId("shield-log").locator("li").count()) === 3 && /hidden box/.test(text) && /1 try\b/.test(text));
    ok(`${name}: the saved copy check that never ran says so`, /Not checked yet/.test(text));
  } else {
    ok(`${name}: the counts are not live, and the page says so without a zero`, /Your website is up\./.test(text) && /not switched on/.test(text) && !/Let through/.test(text));
    ok(`${name}: it does not call a function that is not live`, !asked.some((url) => url.includes("get_my_shield")));
  }
  ok(`${name}: the domain shows as connected`, /maplestreetbakery\.com[\s\S]*Connected/.test(text));
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(`${name}: nothing runs off the side`, over <= 0, String(over));
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/shield-${counts ? "counts" : "today"}-${name}.png`, fullPage: true });
  if (name === "desktop") {
    down = true;
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByRole("alert").waitFor();
    ok("a failed refresh says so and keeps the last good numbers", /could not be loaded right now/.test(await page.getByRole("alert").innerText()) && await summary.isVisible());
    down = false;
    await page.goto(`${base}/client/domain`);
    await page.getByText("Connection complete").waitFor({ timeout: 15000 }).then(() => ok("the domain page shows a connected domain as connected", true), () => ok("the domain page shows a connected domain as connected", false));
  }
  ok(`${name}: no page errors`, errors.length === 0, errors.join());
}
await browser.close();
process.exit(failures ? 1 : 0);

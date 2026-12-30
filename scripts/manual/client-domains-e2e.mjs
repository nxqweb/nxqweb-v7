// Scratch look at the REAL domain pages against a MOCKED Supabase and a mocked name lookup: the finder, the settings table, a stopped domain, the owner's stop button.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/client-domains-e2e.mjs
import { createRequire } from "node:module";
import { domainInstructions, domainRecords } from "../../supabase/functions/_shared/domain-records.mjs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const row = { id: "d1", domain_name: "maplestreetbakery.com", status: "waiting_dns", automation_state: "action_required", automation_enabled: true, dns_status: "pending", ssl_status: "waiting_for_dns", last_checked_at: new Date().toISOString(), next_check_at: new Date().toISOString(), automation_error: null,
  action_required_message: "Enter the settings below where you bought maplestreetbakery.com. Terium will recheck automatically and tell you when it is live.", dns_instructions: domainInstructions(domainRecords("maplestreetbakery.com", "maple-street-bakery.netlify.app")), registrar_name: "GoDaddy", dns_provider: null, requested_at: new Date().toISOString() };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
const browser = await chromium.launch();
await Promise.all([["computer", 1200, "dark"], ["phone", 360, "dark"], ["light", 1200, "light"]].map(async ([name, width, theme]) => {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  let domains = [];
  let lookupDown = false;
  let stopCall = null;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(([s, look]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-look", look); }, [session, theme]);
  await page.route("**/auth/v1/**", (r) => json(r, r.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (r) => {
    const url = r.request().url();
    if (url.includes("/rpc/current_client_domain_page")) return json(r, domains);
    if (url.includes("/rpc/owner_set_client_domain_stopped")) { stopCall = r.request().postDataJSON(); return json(r, { ok: true, message: "maplestreetbakery.com comes off the website in a few minutes." }); }
    if (url.includes("/rpc/")) return json(r, url.includes("lifecycle") ? { needs_take_down: [], first_month: [], paused: [] } : {});
    if (url.includes("client_domains")) return json(r, [{ ...row, automation_state: "connected", status: "connected", clients: { business_name: "Maple Street Bakery" } }]);
    if (url.includes("owner_users") && !page.url().includes("/owner/")) return json(r, /pgrst\.object/.test(r.request().headers().accept || "") ? null : []);
    if (url.includes("owner_users")) return json(r, /pgrst\.object/.test(r.request().headers().accept || "") ? { id: "o1", auth_user_id: user.id } : [{ id: "o1", auth_user_id: user.id }]);
    return json(r, []);
  });
  await page.route("https://rdap.verisign.com/**", (r) => json(r, {}, lookupDown ? 429 : /\/(maplestreetbakery|maplestreet|getmaplestreet)\.com$/.test(r.request().url()) ? 200 : 404));
  const shot = async (part) => { const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${name}: ${part}: nothing runs off the side`, over <= 0, String(over)); if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/domains-${part}-${name}.png`, fullPage: true }); };

  await page.goto(`${base}/client/domain`);
  const finder = page.getByTestId("domain-finder");
  await finder.waitFor({ timeout: 20000 });
  await finder.getByLabel("Business name").fill("Maple Street Bakery");
  await finder.getByRole("button", { name: "Find names" }).click();
  await finder.getByRole("status").waitFor();
  const text = await finder.innerText();
  ok(`${name}: taken names are not offered, free ones are`, !/^maplestreetbakery\.com$/m.test(text) && /^maplestreetbakery\.net$/m.test(text) && /already taken/.test(text));
  ok(`${name}: it says nothing is bought`, /Nothing is bought or held/.test(text));
  ok(`${name}: twelve first, the rest on request`, (await finder.locator("li").count()) === 12);
  await shot("finder");
  lookupDown = true;
  await finder.getByRole("button", { name: "Find names" }).click();
  await finder.getByRole("alert").waitFor();
  ok(`${name}: a lookup that is down is not shown as free names`, (await finder.locator("li").count()) === 0);
  domains = [row];
  await page.reload();
  await page.locator(".domain-record-table").waitFor();
  const card = await page.locator(".domain-guide-card").innerText();
  ok(`${name}: the exact settings are there and nobody has to review`, /75\.2\.60\.5/.test(card) && /maple-street-bakery\.netlify\.app/.test(card) && !/review/i.test(card) && await finder.count() === 0);
  await shot("settings");
  domains = [{ ...row, status: "failed", automation_state: "stopped", automation_enabled: false, action_required_message: null }];
  await page.reload();
  await page.getByText("We stopped this domain").waitFor();
  ok(`${name}: a stopped domain says so and the finder is back`, await finder.count() === 1);
  await page.goto(`${base}/owner/client-lifecycle`);
  const owner = page.getByTestId("owner-domains");
  if (await owner.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    await owner.getByRole("button", { name: "Stop this domain" }).click();
    ok(`${name}: the owner must write why`, await owner.getByRole("button", { name: "Stop maplestreetbakery.com" }).isDisabled());
    await owner.getByLabel("Why?").fill("Wrong business");
    await shot("owner");
    await owner.getByRole("button", { name: "Stop maplestreetbakery.com" }).click();
    await owner.getByRole("status").waitFor();
    ok(`${name}: the stop button sends the right thing`, stopCall?.stop_domain === true && stopCall?.target_domain_id === "d1" && stopCall?.reason_text === "Wrong business");
  } else ok(`${name}: the owner page opened`, false, page.url());
  ok(`${name}: no page errors`, errors.length === 0, errors.join(" | "));
}));
await browser.close();
console.log(failures ? `${failures} FAILED` : "All good.");
process.exit(failures ? 1 : 0);

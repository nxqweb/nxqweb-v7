// Scratch look at the REAL "Your own website" card against a MOCKED Supabase: not watched yet, watched with a problem, moved to a new address, and hidden before the database update.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/house-site-e2e.mjs
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const json = (r, body, status = 200) => r.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
const at = new Date(Date.now() - 1200000).toISOString();
const version = { commit: "a".repeat(40), branch: "release/live", repository: "some-company/some-app" };
const watched = { watching: true, url: base, open_problems: 1, saved_versions: 3, last_saved_at: at, checks: [{ type: "backup_check", ok: true, at }, { type: "uptime_check", ok: true, at }, { type: "seo_check", ok: false, at }] };
const browser = await chromium.launch();
await Promise.all([["computer", 1200, "dark"], ["phone", 360, "dark"], ["light", 1200, "light"]].map(async ([name, width, theme]) => {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  let site = { watching: false };
  let published = version;
  let call = null;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(([s, look]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-look", look); }, [session, theme]);
  await page.route("**/auth/v1/**", (r) => json(r, r.request().url().includes("/user") ? user : {}));
  await page.route("**/version.json", (r) => published ? json(r, published) : r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html>" }));
  await page.route("**/rest/v1/**", (r) => {
    const url = r.request().url();
    if (url.includes("/rpc/owner_house_site_overview")) return site ? json(r, site) : json(r, { code: "PGRST202", message: "Could not find the function" }, 404);
    if (url.includes("/rpc/owner_watch_house_site")) { call = r.request().postDataJSON(); site = { watching: true, url: base, checks: [], open_problems: 0, saved_versions: 0, last_saved_at: null }; return json(r, { success: true, message: `Watching ${base}. The first results show up within about an hour.` }); }
    if (url.includes("/rpc/")) return json(r, url.includes("lifecycle") ? { needs_take_down: [], first_month: [], paused: [] } : {});
    if (url.includes("owner_users")) return json(r, /pgrst\.object/.test(r.request().headers().accept || "") ? { id: "o1", auth_user_id: user.id } : [{ id: "o1", auth_user_id: user.id }]);
    return json(r, []);
  });
  const card = page.getByTestId("owner-house-site");
  const open = async () => { await page.goto(`${base}/owner/client-lifecycle`); await card.waitFor({ timeout: 20000 }); };
  const shot = async (part) => { const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${name}: ${part}: nothing runs off the side`, over <= 0, String(over)); if (process.env.OUT) await card.screenshot({ path: `${process.env.OUT}/house-${name}-${part}.png` }); };

  await open();
  const start = card.getByRole("button", { name: `Start watching ${base}` });
  await start.waitFor();
  await shot("start");
  await start.click();
  await card.getByRole("status").waitFor();
  ok(`${name}: one press sends the address and the live version`, call?.site_url === base && call.live_commit === version.commit && call.source_branch === version.branch && call.source_repository === version.repository, JSON.stringify(call));
  ok(`${name}: it says results come later`, /No results yet/.test(await card.innerText()) && await card.getByRole("button").count() === 0);
  site = watched;
  await open();
  await card.locator("li").first().waitFor();
  const text = await card.innerText();
  ok(`${name}: results in plain words, with the problem link`, /OK: Website is up/.test(text) && /Needs a look: Search engines are missing something/.test(text) && /1 open problem\b/.test(text) && await card.locator('a[href="/owner/exceptions"]').count() === 1, text);
  ok(`${name}: it says what a saved version is not`, /3 saved versions/.test(text) && /does not hold client accounts, orders or messages/.test(text));
  await shot("watched");
  site = { ...watched, url: "https://old.example" };
  await open();
  await card.getByRole("button", { name: `Watch ${base} instead` }).waitFor();
  site = { watching: false };
  published = null;
  await open();
  ok(`${name}: a copy without a version can't be started`, await card.getByRole("button").isDisabled() && /works after the next site publish/.test(await card.innerText()));
  site = null;
  await page.goto(`${base}/owner/client-lifecycle`);
  await page.waitForLoadState("networkidle");
  ok(`${name}: hidden before the database update`, await card.count() === 0);
  ok(`${name}: no page errors`, errors.length === 0, errors.join(" | "));
}));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll house site page checks passed.");
process.exit(failures ? 1 : 0);

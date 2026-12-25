// The REAL /client/business/seo page against a mocked Supabase: never checked, all fine, things to fix, hidden from search. Desktop and phone width.
// Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199), then: OUT=/tmp node scripts/manual/client-seo-e2e.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : ` ${detail}`}`); if (!pass) failures += 1; };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-15T00:00:00Z" };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const artifact = (artifact_type, status = "published", listed = true) => ({ artifact_type, status, last_verified_at: "2026-12-20T18:00:00Z", metadata: { checked_by: "run-website-maintenance", listed, pages_checked: ["/", "/services.html", "/locations/chico/"] } });
const all = (status, listed) => ["sitemap", "robots", "local_business_schema"].map((type) => artifact(type, type === "sitemap" ? status : "published", listed));
const issue = { id: "i1", severity: "high", status: "open", title: "A page does not open", summary: "It did not open when we checked.", auto_fixable: false, evidence: { pages: ["/services.html"] } };
const cases = [
  ["never checked", { issues: [], artifacts: [] }, [/Not checked yet/, /Not known yet/, /first check has not run yet/], [/nothing to fix/, /What is set up/]],
  ["all fine", { issues: [{ ...issue, status: "resolved" }], artifacts: all("published") }, [/December 20, 2026 found nothing to fix/, /Home, Services, Locations, chico/i, /nobody can promise one/], [/does not open/]],
  ["things to fix", { issues: [issue], artifacts: all("pending") }, [/A page does not open/, /Where: Services/, /Site map: not found/, /needs a person/], [/nothing to fix/]],
  ["hidden", { issues: [], artifacts: all("pending", false) }, [/set to stay out of search/], []],
];
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const json = (route, body) => route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(body) });
const browser = await chromium.launch();
await Promise.all([["desktop", 1200], ["phone", 360]].flatMap(([size, width]) => cases.map(async ([name, data, has, hasNot]) => {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((value) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)), session);
  await page.route("**/auth/v1/**", (route) => json(route, route.request().url().includes("/user") ? user : {}));
  await page.route("**/rest/v1/**", (route) => { const url = route.request().url(); return json(route, url.includes("business_seo_issues") ? data.issues : url.includes("project_seo_artifacts") ? data.artifacts : url.includes("refresh_runs") ? [] : url.includes("/clients") || url.includes("/projects") ? { id: "p1", status: "active" } : []); });
  await page.goto(`${base}/client/business/seo`);
  await page.getByText("Pages read", { exact: true }).waitFor({ timeout: 20000 });
  const text = await page.locator("main").last().innerText();
  ok(`${size}, ${name}: says what is true and nothing more`, has.every((part) => part.test(text)) && !hasNot.some((part) => part.test(text)), text.slice(0, 900));
  ok(`${size}, ${name}: fits, no errors`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0 && errors.length === 0, errors.join());
  if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/seo-${size}-${name.replaceAll(" ", "-")}.png`, fullPage: true });
})));
await browser.close();
process.exit(failures ? 1 : 0);

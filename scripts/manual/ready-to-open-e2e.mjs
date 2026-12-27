// Real-browser check of the owner page "Ready to open" with a pretend Supabase. Start the app first (VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock npx vite --port 5199). SHOT=dir saves pictures.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, good) => { if (good) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const user = { id: "00000000-0000-0000-0000-0000000000aa", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {}, factors: [] };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const browser = await chromium.launch();
async function open(width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addInitScript(([value]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)); }, [session]);
  const page = await context.newPage();
  const send = (route, body) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route("**/auth/v1/**", (route) => send(route, user));
  await page.route("**/rest/v1/**", (route) => {
    const url = decodeURIComponent(route.request().url()); const single = (route.request().headers().accept || "").includes("vnd.pgrst.object");
    if (url.includes("/owner_users")) return send(route, single ? { id: "o1" } : [{ id: "o1" }]);
    if (url.includes("/rpc/owner_plan_payment_settings")) return send(route, { starter_url: "https://buy.stripe.com/test_abc123", growth_url: "", intelligence_url: "", pay_note: "" });
    if (url.includes("ingest-stripe-webhook")) return send(route, { status: "healthy", last_success_at: "2026-12-01T00:00:00Z", last_error: null, metadata: {} });
    if (url.includes("/launch_readiness_checks")) return send(route, [{ check_key: "cron_healthy", required: true, status: "ready", evidence: {} }, { check_key: "owner_launch_signoff", required: true, status: "unknown", evidence: {} }]);
    return send(route, single ? null : []);
  });
  await page.goto(`${base}/owner/ready-to-open`); await page.getByTestId("ready-headline").waitFor();
  return page;
}
for (const width of [390, 1280]) {
  const page = await open(width);
  ok(`${width}: the headline counts and names the next thing`, /0 of 10 done\. Next: Your own web address\./.test(await page.getByTestId("ready-headline").innerText()));
  ok(`${width}: only the next thing is open`, (await page.locator("details[open]").count()) === 1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/ready-${width}.png`, fullPage: true });
  await page.getByTestId("ready-stripe").locator("summary").click();
  const stripe = await page.getByTestId("ready-stripe").innerText();
  ok(`${width}: Stripe says what is there and gives the exact webhook address`, /1 has a test link/.test(stripe) && /Stripe messages arrive here/.test(stripe) && /mock\.supabase\.co\/functions\/v1\/ingest-stripe-webhook/.test(stripe));
  ok(`${width}: no sideways scroll`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  if (process.env.SHOT) await page.getByTestId("ready-stripe").screenshot({ path: `${process.env.SHOT}/ready-stripe-${width}.png` });
  ok(`${width}: the receptionist stands under "later" and names its keys`, await page.getByRole("heading", { name: "Later, when you want it" }).isVisible());
  await page.getByTestId("ready-receptionist").locator("summary").click();
  ok(`${width}: with every key it needs`, /NXQ_RECEPTIONIST_PROVIDER_KEY[\s\S]*NXQ_RECEPTIONIST_ENABLED/.test(await page.getByTestId("ready-receptionist").innerText()));
  if (process.env.SHOT) await page.getByTestId("ready-receptionist").screenshot({ path: `${process.env.SHOT}/ready-receptionist-${width}.png` });
  await page.getByTestId("ready-hosting").locator("summary").click(); await page.getByLabel("Both are on a paid plan").check();
  ok(`${width}: a tick counts`, /^1 of 10/.test(await page.getByTestId("ready-headline").innerText()) && (await page.getByTestId("ready-hosting").getAttribute("data-state")) === "done");
  await page.reload(); await page.getByTestId("ready-headline").waitFor();
  ok(`${width}: and is still there after a reload`, /^1 of 10/.test(await page.getByTestId("ready-headline").innerText()));
}
await browser.close();
if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");

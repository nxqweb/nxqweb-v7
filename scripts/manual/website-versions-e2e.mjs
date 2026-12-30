// Real-browser check of "Go back to an older version" on /owner/production-status against a MOCKED Supabase (every network call is intercepted, nothing real is contacted).
// Start the dev server first, see scripts/manual/README.md "Run". SHOT=dir saves a picture.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: "id-owner", aud: "authenticated", role: "authenticated", email: "owner@example.com", app_metadata: {}, user_metadata: {}, factors: [] };
const session = { access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user.id, role: "authenticated", aal: "aal1", exp: 4102444800 })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
const versions = ["2026-12-20", "2026-12-12", "2026-12-01"].map((day, index) => ({ id: String(index).repeat(24), made_at: `${day}T12:00:00Z`, look: `https://${index}--shop.netlify.app`, live: index === 0 }));
const state = { sent: [], refuse: true };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await context.addInitScript(([value]) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)), [session]);
const page = await context.newPage();
const send = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
await page.route("**/auth/v1/**", (route) => send(route, route.request().url().includes("/user") ? user : {}));
await page.route("**/rest/v1/**", (route) => {
  const request = route.request(); const single = request.headers().accept?.includes("vnd.pgrst.object"); const table = new URL(request.url()).pathname.split("/").pop();
  if (request.method() === "OPTIONS") return send(route, {});
  if (table === "owner_users") return send(route, single ? { id: "row" } : [{ id: "row" }]);
  if (table === "project_deployment_configs") return send(route, [{ project_id: "p1", production_url: "https://shop.test", clients: { business_name: "Test Bakery" } }]);
  return send(route, single ? null : []);
});
await page.route("**/functions/v1/website-versions", (route) => {
  if (route.request().method() === "OPTIONS") return send(route, {});
  const body = route.request().postDataJSON(); state.sent.push(body);
  if (!body.deploy_id) return send(route, { versions });
  if (state.refuse) return send(route, { error: "An update of this website is going online right now. Try again when it is done." }, 409);
  versions.forEach((version) => { version.live = version.id === body.deploy_id; }); return send(route, { version: versions.find((version) => version.live), sure: true, noted: true });
});

await page.goto(`${base}/owner/production-status`); const card = page.getByTestId("website-versions"); await card.waitFor();
await card.getByRole("option", { name: "Test Bakery" }).waitFor({ state: "attached" }); await card.getByLabel("Website").selectOption("p1");
await card.getByText("Live now").waitFor();
ok("every version is listed, the live one has no button", (await card.getByRole("button", { name: "Go back to this version" }).count()) === 2);
await card.getByRole("button", { name: "Go back to this version" }).first().click();
ok("one tap changes nothing yet", state.sent.every((body) => !body.deploy_id));
if (process.env.SHOT) await card.screenshot({ path: `${process.env.SHOT}/versions.png` });
await card.getByRole("button", { name: "Yes, make it live" }).click(); await card.getByText("going online right now").waitFor(); ok("a refusal is shown in the server's plain words", true);
state.refuse = false;
await card.getByRole("button", { name: "Go back to this version" }).first().click(); await card.getByRole("button", { name: "Yes, make it live" }).click();
await card.getByText("Done. That version is live again.").waitFor();
ok("the right version is asked for, with the confirmation", state.sent.some((body) => body.deploy_id === versions[1].id && body.confirmation === "GO_BACK" && body.project_id === "p1"));
ok("no sideways scroll on a phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll go-back browser checks passed.");
process.exit(failures ? 1 : 0);

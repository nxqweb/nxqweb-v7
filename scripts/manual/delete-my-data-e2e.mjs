// Real-browser check of "Delete my account and data" against a MOCKED Supabase (every network call is intercepted, nothing real is contacted): the client asks with their
// password, sees the day, keeps the account; the owner reads the list and the switch. Start the dev server first, see scripts/manual/README.md "Run". SHOT=dir saves pictures.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const browser = await chromium.launch();

async function visitor(who, { missing = false } = {}) {
  const state = { calls: [], requests: [], enabled: false, days: null };
  const user = { id: `id-${who}`, aud: "authenticated", role: "authenticated", email: `${who}@example.com`, app_metadata: {}, user_metadata: {}, factors: [] };
  const session = { access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: user.id, role: "authenticated", aal: "aal1", exp: 4102444800 })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.addInitScript(([value]) => localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)), [session]);
  const page = await context.newPage();
  const send = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
  await page.route("**/auth/v1/**", (route) => {
    const request = route.request(); const path = new URL(request.url()).pathname.split("/auth/v1")[1];
    if (request.method() === "OPTIONS") return send(route, {});
    if (path === "/token") return request.postDataJSON().password === "a long password" ? send(route, session) : send(route, { error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
    return send(route, path === "/user" ? user : {});
  });
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request(); if (request.method() === "OPTIONS") return send(route, {});
    const name = new URL(request.url()).pathname.split("/").pop(); const single = request.headers().accept?.includes("vnd.pgrst.object"); const values = request.method() === "POST" ? request.postDataJSON() : null;
    if (request.url().includes("/rpc/")) state.calls.push(name);
    if (missing && /deletion/.test(name)) return send(route, { code: "PGRST202", message: "Could not find the function" }, 404);
    if (name === "confirm_current_account_deletion") { state.requests = [{ id: "1", request_code: "DSR-1", request_type: "delete", status: "queued", requested_at: "2026-12-25T00:00:00Z", due_at: "2027-01-24T12:00:00Z", result: null }]; return send(route, { request_code: "DSR-1", erase_after: "2027-01-24T12:00:00Z" }); }
    if (name === "cancel_current_account_deletion") { state.requests[0].status = "cancelled"; return send(route, true); }
    if (name === "data_subject_requests") return send(route, state.requests);
    if (name === "owner_set_data_deletion") { state.enabled = values.target_enabled; state.days = values.target_left_after_days; return send(route, null); }
    if (name === "owner_data_deletions") return send(route, { enabled: state.enabled, left_after_days: state.days, requests: [
      { id: "1", code: "DSR-1", status: "queued", erase_after: "2027-01-24T12:00:00Z", reason: "asked", business_name: "Test Bakery", still_paying: true, by_hand: null, problem: null },
      { id: "2", code: "DSR-2", status: "completed", erase_after: "2026-12-20T12:00:00Z", reason: "left", business_name: "Old Shop", still_paying: false, by_hand: { websites: [{ netlify_site_id: "site-1", github: "company/old-shop", address: "https://old-shop.test" }], stripe_customer: "cus_test" }, problem: null }] });
    if (name === (who === "owner" ? "owner_users" : "clients")) return send(route, single ? { id: "row", business_name: "Test" } : [{ id: "row", business_name: "Test" }]);
    return send(route, single ? null : []);
  });
  return { page, state };
}
const shot = async (page, name) => { if (process.env.SHOT) await page.getByTestId(name.startsWith("owner") ? "data-deletion" : "delete-my-data").screenshot({ path: `${process.env.SHOT}/${name}.png` }); };

{ // The client asks, then changes their mind
  const { page, state } = await visitor("client");
  await page.goto(`${base}/client/security-privacy`); const card = page.getByTestId("delete-my-data"); await card.waitFor();
  await card.getByRole("button", { name: "Delete my account and data" }).click(); await shot(page, "client-ask");
  await card.getByLabel("Your password").fill("wrong"); await card.getByRole("button", { name: "Delete everything in 30 days" }).click();
  await card.getByText("That password did not match").waitFor(); ok("a wrong password asks for nothing", !state.calls.includes("confirm_current_account_deletion"));
  await card.getByLabel("Your password").fill("a long password"); await card.getByRole("button", { name: "Delete everything in 30 days" }).click();
  await card.getByText(/Your account will be deleted after January 24, 2027/).waitFor(); await shot(page, "client-planned"); ok("the right password plans it and shows the day", true);
  ok("no sideways scroll on a phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await card.getByRole("button", { name: "Keep my account" }).click(); await card.getByText("Nothing will be deleted").waitFor(); ok("it can be stopped", state.requests[0].status === "cancelled");
}
{ // Before the database update
  const { page, state } = await visitor("client", { missing: true });
  await page.goto(`${base}/client/security-privacy`); const card = page.getByTestId("delete-my-data");
  await card.getByRole("button", { name: "Delete my account and data" }).click(); await card.getByLabel("Your password").fill("a long password"); await card.getByRole("button", { name: "Delete everything in 30 days" }).click();
  await card.getByText("We have your request").waitFor(); ok("without the database update the request reaches the team and promises no day", state.calls.includes("submit_current_account_data_request"));
}
{ // The owner
  const { page, state } = await visitor("owner");
  await page.goto(`${base}/owner/security`); const card = page.getByTestId("data-deletion"); await card.waitFor(); await shot(page, "owner-list");
  const words = await card.innerText();
  ok("the owner sees who still pays and what is left by hand", /They still have a plan, so nothing is deleted/.test(words) && /delete the website https:\/\/old-shop.test/.test(words) && /company\/old-shop/.test(words) && /cus_test/.test(words));
  await card.getByRole("button", { name: "Switch it on" }).click(); ok("switching on asks first", !state.enabled);
  await card.getByRole("button", { name: "Yes, switch it on" }).click(); await card.getByText("Due accounts are deleted at night").waitFor(); ok("then it is on", state.enabled);
  await card.getByLabel("Delete clients who cancelled").selectOption("90"); await page.waitForTimeout(300); ok("the number of days is saved and the switch stays", state.days === 90 && state.enabled);
  ok("no sideways scroll on a phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
}
{ // Owner page before the database update
  const { page } = await visitor("owner", { missing: true });
  await page.goto(`${base}/owner/security`); await page.getByTestId("two-step-card").waitFor(); await page.waitForTimeout(300); ok("without the database update the owner card stays hidden", (await page.getByTestId("data-deletion").count()) === 0);
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll delete-my-data browser checks passed.");
process.exit(failures ? 1 : 0);

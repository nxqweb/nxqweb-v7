// Real-browser check of two-step login against a MOCKED Supabase (every network call is intercepted, nothing real is contacted): password, then code, then the page;
// a session that skipped the code; setting it up; changing a password without losing the second step. Start the dev server first, see scripts/manual/README.md "Run". SHOT=dir saves pictures.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (aal, who) => `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: who, role: "authenticated", aal, amr: [{ method: "password", timestamp: 1 }], exp: 4102444800 })}.c2ln`;
const factor = { id: "f1", status: "verified", factor_type: "totp", friendly_name: "Authenticator app 1", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
const browser = await chromium.launch();

async function visitor({ who = "owner", factors = [], aal = null }) {
  const state = { factors: [...factors], refused: 0, calls: [], level: aal };
  const user = () => ({ id: `id-${who}`, aud: "authenticated", role: "authenticated", email: `${who}@example.com`, app_metadata: {}, user_metadata: {}, factors: state.factors });
  const session = (level) => ({ access_token: token(level, `id-${who}`), refresh_token: `r-${level}`, token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: user() });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  if (aal) await context.addInitScript(([value]) => { if (!localStorage.getItem("sb-mock-auth-token")) localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)); }, [session(aal)]);
  const page = await context.newPage();
  const send = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
  await page.route("**/auth/v1/**", (route) => {
    const request = route.request(); if (request.method() === "OPTIONS") return send(route, {});
    const path = new URL(request.url()).pathname.split("/auth/v1")[1]; state.calls.push(`${request.method()} ${path}`);
    if (path === "/token") return send(route, session(new URL(request.url()).search.includes("refresh") ? state.level || "aal1" : "aal1"));
    if (path === "/factors" && request.method() === "POST") { state.factors.push({ ...factor, id: "f2", status: "unverified" }); return send(route, { id: "f2", type: "totp", friendly_name: "x", totp: { qr_code: "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10'/></svg>", secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/x" } }); }
    if (path.endsWith("/challenge")) return send(route, { id: "c1", type: "totp", expires_at: 4102444800 });
    if (path.endsWith("/verify")) {
      if (request.postDataJSON().code !== "123456") return send(route, { code: "mfa_verification_failed", error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" }, 422);
      state.factors.forEach((item) => { item.status = "verified"; }); state.level = "aal2"; return send(route, session("aal2"));
    }
    if (path === "/user" && request.method() === "PUT") { state.changedAt = request.headers().authorization.includes(part({ sub: `id-${who}`, role: "authenticated", aal: "aal2", amr: [{ method: "password", timestamp: 1 }], exp: 4102444800 })) ? "aal2" : "aal1"; return send(route, user()); }
    return send(route, path === "/user" ? user() : {});
  });
  // The pretend data API refuses like draft migration 57 does.
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request(); if (request.method() === "OPTIONS") return send(route, {});
    if (state.factors.some((item) => item.status === "verified") && !request.headers().authorization?.includes(part({ sub: `id-${who}`, role: "authenticated", aal: "aal2", amr: [{ method: "password", timestamp: 1 }], exp: 4102444800 }))) { state.refused += 1; return send(route, { code: "42501", message: "Two-step code needed." }, 403); }
    const single = request.headers().accept?.includes("vnd.pgrst.object"); const table = new URL(request.url()).pathname.split("/").pop();
    if (table === (who === "owner" ? "owner_users" : "clients")) return send(route, single ? { id: "row", business_name: "Test" } : [{ id: "row", business_name: "Test" }]);
    return send(route, single ? null : []);
  });
  return { page, state };
}
const shot = async (page, name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
const signIn = async (page) => { await page.goto(`${base}/portal/login`); await page.getByLabel("Email").fill("a@example.com"); await page.getByLabel("Password").fill("a long password"); await page.getByRole("button", { name: /Log in to portal/ }).click(); };

{ // Password, wrong code, right code
  const { page, state } = await visitor({ factors: [factor] });
  await signIn(page); await page.getByTestId("two-step-code").waitFor();
  ok("after the password the code is asked, before anything is read", state.refused === 0);
  await shot(page, "two-step-code");
  await page.getByLabel("Code").fill("000 000"); await page.getByRole("button", { name: "Continue" }).click();
  await page.getByText("That code did not match").waitFor(); ok("a wrong code says so and stays", true);
  await page.getByLabel("Code").fill("123456"); await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL("**/owner"); ok("the right code opens the owner pages", state.refused === 0);
}
{ // The code was skipped
  const { page, state } = await visitor({ factors: [factor], aal: "aal1" });
  await page.goto(`${base}/owner/files`); await page.getByTestId("two-step-code").waitFor();
  ok("a session that skipped the code is asked on every signed-in page", state.refused === 0);
  await page.getByLabel("Code").fill("123456"); await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("navigation", { name: "Owner pages" }).waitFor(); ok("and then the page it wanted opens", page.url().endsWith("/owner/files"));
}
{ // Owner without a second step
  const { page } = await visitor({ aal: "aal1" });
  await page.goto(`${base}/owner/files`); await page.getByTestId("owner-two-step-notice").waitFor(); await shot(page, "owner-notice");
  await page.getByRole("link", { name: "Set up two-step login" }).click(); await page.getByTestId("two-step-card").waitFor();
  ok("the backup says honestly that it is not on", /Not switched on yet/.test(await page.getByTestId("backup-status").innerText()));
  await page.getByRole("button", { name: "Set up two-step login" }).click(); await page.getByTestId("two-step-setup").waitFor(); await shot(page, "two-step-setup");
  ok("the picture and the key are shown", /JBSWY3DPEHPK3PXP/.test(await page.getByTestId("two-step-setup").innerText()));
  ok("no sideways scroll on a phone", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await page.getByLabel("Code from the app").fill("123456"); await page.getByRole("button", { name: "Turn it on" }).click();
  await page.getByText("From now on, logging in needs").waitFor(); ok("it can be switched on", true);
}
{ // Client with two steps changes the password
  const { page, state } = await visitor({ who: "client", factors: [factor], aal: "aal2" });
  await page.goto(`${base}/client/settings`); await page.getByTestId("two-step-card").waitFor(); await shot(page, "client-settings");
  await page.getByLabel("Current password").last().fill("a long password"); await page.getByLabel("New password", { exact: true }).fill("another long password"); await page.getByLabel("Confirm new password").fill("another long password");
  await page.getByRole("button", { name: "Change password" }).click(); await page.getByText("Password updated successfully").waitFor();
  ok("the password check does not throw the session back to password only", state.changedAt === "aal2");
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll two-step login browser checks passed.");
process.exit(failures ? 1 : 0);

// Real-browser check of the smaller walkthrough gaps (drafts 72 to 74) against a MOCKED Supabase: the client's own data copy, booking emails, and the owner's side of the first look.
// The terms box is shown on a throwaway page of the dev server, because the sign-up page only shows it once the legal pages are approved.
// SHOT=dir saves screenshots. Needs the dev server (see scripts/manual/README.md).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: { business_name: "Dana Plumbing" } };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" };
const missing = { status: 404, body: { code: "PGRST202", message: "Could not find the function" } };
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const pageErrors = [];

async function open(path, { tables = {}, rpc = {}, width = 390, mount = "" } = {}) {
  const calls = [];
  const row = { id: "c1", business_name: "Dana Plumbing", status: "active", billing_status: "active", monthly_price: 50, auth_user_id: user.id, qa_only: false };
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true });
  await ctx.addInitScript(([s]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); }, [session]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${path}: ${e.message}`));
  await page.route("**/{rest,auth,storage,functions}/v1/**", async (route) => {
    const url = route.request().url();
    let status = 200; let data = {};
    if (url.includes("/auth/")) data = url.includes("/user") ? user : {};
    else if (url.includes("/rpc/")) {
      const fn = url.split("/rpc/")[1].split("?")[0]; const body = JSON.parse(route.request().postData() || "{}");
      calls.push({ fn, body });
      const answer = typeof rpc[fn] === "function" ? rpc[fn](body) : rpc[fn];
      if (answer?.status && answer.body) { status = answer.status; data = answer.body; } else data = answer === undefined ? (/_page$|^owner_list_/.test(fn) ? [] : {}) : answer;
    } else if (url.includes("/rest/")) {
      const one = (route.request().headers().accept || "").includes("pgrst.object");
      const table = url.split("/rest/v1/")[1].split("?")[0];
      const found = { clients: [row], projects: [{ id: "p1", client_id: "c1", website_status: "live" }], owner_users: [{ auth_user_id: user.id, id: "o1" }], ...tables }[url.includes("qa_only=eq.true") ? "test_clients" : table];
      data = one ? found?.[0] ?? {} : found ?? [];
    }
    await route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(data) });
  });
  if (mount) await page.route("**/look-stage", async (route) => { const html = await (await fetch(`${base}/`)).text(); await route.fulfill({ contentType: "text/html", body: html.replace(/<script type="module" src="\/src\/main\.tsx[^"]*"><\/script>/, `<script type="module">${mount}</script>`) }); });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  const shot = async (name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
  return { page, calls, shot, last: (fn) => calls.filter((c) => c.fn === fn).at(-1)?.body, done: () => ctx.close() };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// The same copies of React the app itself uses, read from what the dev server sends for main.tsx.
const main = await (await fetch(`${base}/src/main.tsx`)).text();
const dep = (name) => main.match(new RegExp(`"(/node_modules/\\.vite/deps/${name}\\.js[^"]*)"`))?.[1];
const stage = (file, name, props = "{}") => `
import "/src/index.css"; import "/src/styles/agencyStyles.ts"; import React from "${dep("react")}"; import dom from "${dep("react-dom_client")}"; const { createRoot } = dom; import { ${name} } from "/src/components/${file}.tsx";
const Stage = () => { const [agreed, setAgreed] = React.useState(false); return React.createElement("main", { className: "nxq-page" }, React.createElement("section", { className: "portal-shell" }, React.createElement("div", { className: "client-grid" }, React.createElement(${name}, { ...${props}, agreed, onChange: setAgreed })))); };
createRoot(document.getElementById("root")).render(React.createElement(Stage));`;
const look = (more) => ({ run_id: "r1", state: "waiting", goes_online_at: inDays(3), preview_url: "https://look.example.app", rounds_left: 3, ...more });
const center = { healthy_clients: 1, auto_retrying: 0, needs_owner_attention: 0, open_maintenance_alerts: 0, exceptions: [], generated_at: inDays(0) };
const ownerRpc = { owner_exception_center: center, owner_runtime_dispatch_incidents: { open_count: 0, incidents: [], generated_at: inDays(0) }, is_owner: true, owner_waiting_change_requests: [] };

const run = {
  async dataCopy() {
    const t = await open("/client/security-privacy", { tables: { leads: [{ id: "l1", client_id: "c1", contact_name: "<img src=x onerror=alert(1)>", message: "Hello", created_at: inDays(-1) }] } });
    await t.page.getByRole("button", { name: "Get a copy of my data" }).click({ timeout: 8000 });
    await t.page.getByRole("button", { name: "Download to read" }).waitFor({ timeout: 10000 }).catch(() => {});
    ok("the copy is ready right away", (await t.page.getByText(/Your copy is ready/).count()) === 1);
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("data-copy");
    const [file] = await Promise.all([t.page.waitForEvent("download", { timeout: 8000 }), t.page.getByRole("button", { name: "Download to read" }).click()]);
    const html = fs.readFileSync(await file.path(), "utf8");
    ok("the file can be read and runs nothing a stranger typed", /Dana Plumbing/.test(html) && !/<img|<script/.test(html), file.suggestedFilename());
    const reader = await browser.newPage({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 }); await reader.setContent(html);
    if (process.env.SHOT) await reader.screenshot({ path: `${process.env.SHOT}/data-file.png`, fullPage: true });
    ok("the file fits a phone", await noSideScroll(reader)); await reader.close();
    await t.done();
  },
  async ownerExceptions() {
    const job = (id, more) => ({ source: "automation", id, client_id: "c1", business_name: "Dana Plumbing", severity: "high", status: "failed", title: "Automation retries exhausted", summary: "Netlify preview state lookup failed (401).", type: "website_check_preview", attempts: 5, max_attempts: 5, created_at: inDays(-2), ...more });
    const list = { ...center, exceptions: [job("j1"), job("j2", { client_id: "t1", business_name: "Test Tree Service" }), job("j3", { status: "waiting_on_billing", severity: "warning", title: "Waiting on the client's plan or billing" })] };
    const tables = { test_clients: [{ id: "t1" }], automation_escalations: [{ id: "e1", client_id: "t1", escalation_type: "client_file_security_alert", severity: "critical", status: "open", title: "Uploaded client file was quarantined", summary: "Not released.", created_at: inDays(-80), clients: { business_name: "Test Tree Service" } }] };
    for (const width of [390, 1280]) {
      const t = await open("/owner/exceptions", { width, tables, rpc: { ...ownerRpc, owner_exception_center: list } });
      const count = t.page.locator("section.panel", { hasText: "Needs owner attention" }).first();
      ok(`${width}: only the one thing the owner can act on is counted`, /^\s*1\s/.test(await count.innerText().catch(() => "")), await count.innerText().catch(() => "missing"));
      ok(`${width}: the rest is still there, folded`, await t.page.getByText("Waiting by itself (1)").isVisible() && await t.page.getByText("Test accounts (2)").isVisible());
      await t.page.getByText("Test accounts (2)").click(); ok(`${width}: and opens`, await t.page.getByText("Uploaded client file was quarantined").isVisible());
      ok(`${width}: nothing sticks out`, await noSideScroll(t.page)); await t.shot(`owner-exceptions-${width}`); await t.done();
    }
  },
  async ownerLooks() {
    let state = { ask_first: false, days: 3, waiting: [] };
    const t = await open("/owner/exceptions", { rpc: { ...ownerRpc, owner_site_looks: (body) => (state = body.new_settings ? { ...state, ...body.new_settings, waiting: [look({ business_name: "Dana Plumbing" })] } : state), owner_put_website_online: () => (state = { ...state, waiting: [] }) } });
    const card = t.page.getByTestId("owner-site-looks"); await card.waitFor({ timeout: 8000 }).catch(() => {});
    ok("it starts switched off", (await card.getByRole("checkbox").isChecked()) === false && await card.getByRole("combobox").isDisabled());
    await card.getByRole("checkbox").click(); await card.getByText("Dana Plumbing").waitFor({ timeout: 8000 }).catch(() => {});
    ok("switching on is saved with the days", JSON.stringify(t.last("owner_site_looks")?.new_settings) === JSON.stringify({ ask_first: true, days: 3 }));
    ok("phone width: nothing sticks out", await noSideScroll(t.page)); await t.shot("owner-looks");
    await card.getByRole("button", { name: "Put it online now" }).click(); await card.getByText("No website is waiting").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the owner can put it online", t.last("owner_put_website_online")?.target_run_id === "r1"); await t.done();
    const old = await open("/owner/exceptions", { rpc: { ...ownerRpc, owner_site_looks: missing } });
    ok("before the database update the card is not there", (await old.page.getByTestId("owner-site-looks").count()) === 0); await old.done();
  },
  async clientLook() {
    const tables = { projects: [{ id: "p1", client_id: "c1", website_status: "building" }] };
    const t = await open("/client", { tables, rpc: { current_client_site_look: look(), decide_current_client_site_look: look({ state: "changes", rounds_left: 2 }) } });
    const card = t.page.getByTestId("site-look"); await card.waitFor({ timeout: 8000 }).catch(() => {});
    ok("the client can look, put it online or ask for a change", (await card.getByRole("link", { name: "Look at my website" }).getAttribute("href")) === "https://look.example.app/" && /goes online by itself on/.test(await card.textContent()));
    await card.getByRole("button", { name: "I want something changed" }).click(); await card.getByRole("button", { name: "Send my changes" }).click();
    ok("an empty change is not sent", /Write what you want changed first/.test(await card.textContent()) && !t.last("decide_current_client_site_look"));
    await card.getByRole("textbox").fill("Please make the phone number bigger"); ok("phone width: nothing sticks out", await noSideScroll(t.page)); await t.shot("client-look");
    await card.getByRole("button", { name: "Send my changes" }).click(); await card.getByText("We are working on your changes").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the change is sent and the card says so", t.last("decide_current_client_site_look")?.words === "Please make the phone number bigger" && (await card.getByText("We are working on your changes").count()) === 1); await t.done();
    const yes = await open("/client", { tables, rpc: { current_client_site_look: look(), decide_current_client_site_look: { state: "online_soon" } } });
    await yes.page.getByRole("button", { name: "Put it online", exact: true }).click(); ok("going online asks once more first", !yes.last("decide_current_client_site_look"));
    await yes.page.getByRole("button", { name: "Yes, put it online" }).click(); await yes.page.getByText("on its way online").waitFor({ timeout: 8000 }).catch(() => {});
    ok("yes puts it online", yes.last("decide_current_client_site_look")?.decision_value === "ok" && (await yes.page.getByText("on its way online").count()) === 1); await yes.done();
    for (const [name, answer] of [["nothing waits", null], ["the database update is not in", missing]]) { const none = await open("/client", { tables, rpc: { current_client_site_look: answer } }); ok(`no card when ${name}`, (await none.page.getByTestId("site-look").count()) === 0); await none.done(); }
  },
  async bookingEmails() {
    let emails = { on: true, working: false };
    const setup = { has_workspace: true, available: true, status: "active", public_slug: "dana", public_enabled: true, new_requests: 1, display_name: "Dana Plumbing", timezone: "America/Los_Angeles", services: [{ service_key: "cut", name: "Repair", duration_minutes: 30, active: true }], hours: [{ weekday: 1, start: "09:00", end: "17:00" }] };
    const request = { id: "q1", request_code: "BKR-1", status: "requested", service_name: "Repair", requested_start_at: inDays(2), timezone: "America/Los_Angeles", contact_name: "Pat", contact_email: "pat@example.com", created_at: inDays(-1) };
    const rpc = { get_my_booking_setup: setup, list_my_booking_requests: [request], get_my_booking_customer_emails: () => emails, set_my_booking_customer_emails: (body) => (emails = { ...emails, on: body.enabled_value }) };
    const t = await open("/client/booking", { rpc });
    const card = t.page.getByTestId("booking-customer-emails"); await card.waitFor({ timeout: 8000 }).catch(() => {});
    ok("while email is off for everyone the business is told to write itself", (await card.count()) === 1 && /No emails go out yet/.test(await card.textContent()));
    ok("phone width: nothing sticks out", await noSideScroll(t.page)); await t.shot("booking-emails");
    await card.getByRole("checkbox").click(); await t.page.waitForTimeout(400);
    ok("the business can switch it off", t.last("set_my_booking_customer_emails")?.enabled_value === false && !(await card.getByRole("checkbox").isChecked())); await t.done();
    const old = await open("/client/booking", { rpc: { ...rpc, get_my_booking_customer_emails: missing } });
    ok("before the database update the card is not there", (await old.page.getByTestId("booking-customer-emails").count()) === 0); await old.done();
  },
  async terms() {
    const box = await open("/look-stage", { mount: stage("SignupTerms", "SignupTerms", '{ version: "October 17, 2026" }') });
    await box.page.getByRole("checkbox").click().catch(() => {}); ok("after the review there is a box to tick", await box.page.getByRole("checkbox").isChecked()); await box.shot("terms-box"); await box.done();
    const draft = await open("/portal/signup");
    ok("while the pages are a draft sign-up asks for no agreement and still links to both", (await draft.page.getByTestId("signup-terms").count()) === 0 && (await draft.page.locator('form a[href="/terms"], form a[href="/privacy"]').count()) === 2); await draft.done();
  },
};
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(run)) { try { await run[name](); } catch (error) { ok(`${name} finished`, false, error.message.split("\n")[0]); } }
ok("no page errors", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll small gap browser checks passed.");
process.exit(failures ? 1 : 0);

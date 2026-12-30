// Real-browser check of the four basics (draft 55) against a MOCKED Supabase: the "one more detail" box, how to pay, receipts, and the owner's payment links and tax field.
// SHOT=dir saves screenshots. Needs the dev server (see scripts/manual/README.md).
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: { business_name: "Dana Plumbing" } };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const report = "NXQ WEB WEBSITE SETUP REPORT\nBusiness name: Dana Plumbing\nServices / products: Drain cleaning\nTyped signature: Dana Doe\n\nNXQ TARGETED MORE INFO REQUEST\nField key: services\nField label: Services\nRequested info: Please list your prices";
const missing = { status: 404, body: { code: "PGRST202", message: "Could not find the function" } };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const pageErrors = [];

async function open(path, { client, rpc = {}, width = 390, messages = [] }) {
  const calls = [];
  const row = { id: "c1", business_name: "Dana Plumbing", status: "lead", billing_status: "not_configured", billing_provider: null, monthly_price: 50, notes: "", qa_only: false, auth_user_id: user.id, ...client };
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([s]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, [session]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("dialog", (d) => { calls.push({ fn: "confirm", body: d.message() }); void d.accept(); });
  await page.route("**/{rest,auth,storage,functions}/v1/**", async (route) => {
    const url = route.request().url();
    let status = 200; let data = {};
    if (url.includes("/auth/")) data = url.includes("/user") ? user : {};
    else if (url.includes("/rpc/")) {
      const fn = url.split("/rpc/")[1].split("?")[0];
      const body = JSON.parse(route.request().postData() || "{}");
      calls.push({ fn, body });
      const answer = typeof rpc[fn] === "function" ? rpc[fn](body) : rpc[fn];
      if (answer?.status) { status = answer.status; data = answer.body; } else data = answer ?? (/_page$|^owner_list_/.test(fn) ? [] : {});
    } else if (url.includes("/rest/")) {
      const one = (route.request().headers().accept || "").includes("pgrst.object");
      const table = url.split("/rest/v1/")[1].split("?")[0];
      const found = table === "clients" ? row : table === "projects" ? { id: "p1", client_id: "c1", website_status: "not_started" } : table === "product_families" ? { slug: "business" } : table === "product_family_tiers" ? { tier_key: "starter", name: "Starter" } : table === "owner_users" ? { auth_user_id: user.id, id: "o1" } : null;
      if (table === "client_messages" && url.includes("Activation")) data = messages; else data = found ? (one ? found : [found]) : one ? {} : [];
    }
    await route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(data) });
  });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  const shot = async (name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
  return { page, calls, shot, done: () => ctx.close(), sent: () => calls.filter((c) => c.fn === "send_client_portal_message").map((c) => c.body.message_text) };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const due = { payment_due: true, amount: 50, plan_name: "Starter", reference: "TER-12AB", pay_note: "Zelle works too.", pay_url: "https://buy.stripe.com/starter123" };

const run = {
  async moreInfo() {
    const t = await open("/client", { client: { status: "needs_owner_review", billing_status: "active", notes: report } });
    const box = t.page.locator("#targeted-more-info-answer");
    await box.waitFor({ timeout: 8000 }).catch(() => {});
    ok("a client who was asked for one more detail sees the box", (await box.count()) === 1);
    ok("the box holds only their own old answer, and the question is shown", (await box.inputValue()) === "Drain cleaning" && (await t.page.getByText("Please list your prices").count()) > 0);
    ok("the page says one more detail is needed", (await t.page.getByText("One more detail needed").count()) === 1);
    await t.shot("more-info");
    await box.fill("Drain cleaning, $90");
    await t.page.getByRole("button", { name: "Submit requested update" }).click();
    await t.page.waitForTimeout(500);
    const sent = t.calls.find((c) => /submit_current_client/.test(c.fn));
    ok("the answer is sent as a fresh setup report without the old question", Boolean(sent) && JSON.stringify(sent.body).includes("Drain cleaning, $90") && !JSON.stringify(sent.body).includes("MORE INFO REQUEST"), JSON.stringify(t.calls.map((c) => c.fn)));
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.done();
    const waiting = await open("/client", { client: { status: "needs_owner_review", billing_status: "active", notes: report.split("\n\nNXQ TARGETED")[0] } });
    await waiting.page.getByTestId("assistant-chat").waitFor({ timeout: 8000 });
    ok("a client with nothing asked sees no form and no box", (await waiting.page.locator("#targeted-more-info-answer").count()) === 0 && (await waiting.page.getByTestId("request-website-card").count()) === 0);
    await waiting.done();
  },
  async pay() {
    const t = await open("/client", { rpc: { current_client_payment_options: due } });
    const card = t.page.getByTestId("plan-pay-card");
    await card.waitFor();
    const text = await card.textContent();
    ok("a new client sees the price, the plan, the tax words and the note", /\$50\.00 a month for Starter/.test(text) && /Plus sales tax where it applies/.test(text) && /Zelle works too/.test(text), text);
    const href = await t.page.getByTestId("plan-pay-link").getAttribute("href");
    ok("the pay button opens the saved link with the client's code and email", href === "https://buy.stripe.com/starter123?client_reference_id=TER-12AB&prefilled_email=client%40example.com", href);
    ok("I have paid is right next to it", (await card.getByRole("button", { name: /I have paid/ }).count()) === 1);
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("pay-card");
    await t.page.getByTestId("plan-pay-link").evaluate((link) => { link.addEventListener("click", (event) => event.preventDefault()); link.click(); });
    ok("once the payment page was opened, the pay button makes room for a question", (await t.page.getByTestId("plan-pay-opened").count()) === 1 && (await t.page.getByTestId("plan-pay-link").count()) === 0);
    await t.shot("pay-opened");
    await t.page.reload({ waitUntil: "networkidle" });
    ok("that is remembered after a reload", (await t.page.getByTestId("plan-pay-opened").count()) === 1 && (await t.page.getByTestId("plan-pay-link").count()) === 0);
    await t.page.getByTestId("plan-pay-again").click();
    await t.page.getByTestId("plan-pay-link").waitFor();
    ok("a client who did not finish gets the pay button back", (await t.page.getByTestId("plan-pay-link").count()) === 1);
    await t.page.getByRole("button", { name: /I have paid/ }).click();
    await t.page.getByTestId("plan-pay-checking").waitFor();
    ok("I have paid is sent once and the pay button is gone", t.sent().length === 1 && t.sent()[0].startsWith("[Activation request]") && (await t.page.getByTestId("plan-pay-link").count()) === 0);
    await t.shot("pay-checking");
    ok("phone width: nothing sticks out while we check", await noSideScroll(t.page));
    await t.done();
    for (const path of ["/client", "/client/billing", "/client/account"]) {
      const other = await open(path, { client: { product_family_id: "f1", product_tier_id: "t1" }, rpc: { current_client_payment_options: due }, messages: [{ created_at: "2026-12-26T01:00:00.123456+00:00" }] });
      const waits = await other.page.getByTestId("plan-pay-checking").waitFor({ timeout: 8000 }).then(() => true, () => false);
      ok(`${path}: a client who said it on another device cannot pay twice`, waits && (await other.page.getByTestId("plan-pay-link").count()) === 0);
      await other.page.getByTestId("plan-pay-again").click({ timeout: 4000 });
      ok(`${path}: and can take it back`, await other.page.getByTestId("plan-pay-link").waitFor({ timeout: 4000 }).then(() => true, () => false));
      await other.done();
    }
    const self = await open("/client", { rpc: { current_client_payment_options: { ...due, by_itself: true } } });
    ok("where plans switch on by themselves, the page says so", /switches on by itself/.test(await self.page.getByTestId("plan-pay-card").textContent()));
    await self.page.getByTestId("plan-pay-link").evaluate((link) => { link.addEventListener("click", (event) => event.preventDefault()); link.click(); });
    ok("and after the payment page it says there is nothing left to do", /you are done/.test(await self.page.getByTestId("plan-pay-opened").textContent()));
    await self.shot("pay-by-itself");
    const asked = self.calls.filter((c) => c.fn === "current_client_payment_options").length;
    await self.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await self.page.waitForTimeout(400);
    ok("coming back to the page looks for the payment", self.calls.filter((c) => c.fn === "current_client_payment_options").length > asked);
    await self.done();
    const old = await open("/client", { rpc: { current_client_payment_options: missing } });
    await old.page.getByTestId("plan-pay-ask").click();
    await old.page.getByText("Asked. We reply in your messages.").waitFor();
    ok("before the database update the price still shows and one press asks for a link, once", /\$50\.00 a month/.test(await old.page.getByTestId("plan-pay-card").textContent()) && old.sent().length === 1 && old.sent()[0].startsWith("[Payment request]"));
    await old.done();
    const evil = await open("/client", { rpc: { current_client_payment_options: { ...due, pay_url: "https://buy.stripe.com.evil.example/abc123" } } });
    ok("a link to any other place is never shown", (await evil.page.getByTestId("plan-pay-link").count()) === 0 && (await evil.page.getByTestId("plan-pay-ask").count()) === 1);
    await evil.done();
  },
  async receipts() {
    const rows = [{ id: "ab12cd34-0000-0000-0000-000000000000", amount: 54.13, tax_amount: 4.13, currency: "USD", provider: "manual", paid_at: "2026-12-25T20:00:00Z" }];
    const t = await open("/client/billing", { client: { status: "approved", billing_status: "active" }, rpc: { current_client_payment_receipts: rows } });
    await t.page.getByRole("button", { name: "Open receipt" }).click();
    const sheet = await t.page.getByTestId("receipt-sheet").textContent();
    ok("the receipt shows number, business, tax and total", ["R-AB12CD34", "Dana Plumbing", "$50.00", "$4.13", "$54.13", "December 25, 2026"].every((part) => sheet.includes(part)), sheet);
    ok("an active client is not asked to pay", (await t.page.getByTestId("plan-pay-card").count()) === 0);
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("receipt");
    await t.page.getByRole("button", { name: /Print or save/ }).click();
    ok("print opens the print window", (await t.page.evaluate(() => window.__printed)) === 1);
    await t.page.emulateMedia({ media: "print" });
    ok("on paper only the receipt is visible", (await t.page.getByTestId("receipt-sheet").isVisible()) && !(await t.page.getByRole("heading", { name: "Billing", exact: true }).isVisible()));
    if (process.env.SHOT) await t.page.screenshot({ path: `${process.env.SHOT}/receipt-paper.png` });
    await t.done();
    const old = await open("/client/billing", { client: { billing_status: "past_due" }, rpc: { current_client_payment_receipts: missing, current_client_value_history: { payments: [{ id: "ff00ff00-1", status: "active", amount: 50, currency: "USD", provider: "manual", note: "owner note", recorded_at: "2026-11-25T20:00:00Z" }] }, current_client_payment_options: { ...due, pay_url: null } } });
    ok("before the database update the payments come from the history, without the owner's note", (await old.page.getByRole("button", { name: "Open receipt" }).count()) === 1 && (await old.page.getByText("owner note").count()) === 0);
    ok("a late client sees what is due and can ask for a link, without first-month words", /\$50\.00 a month/.test(await old.page.getByTestId("plan-pay-card").textContent()) && !/first month/i.test(await old.page.getByTestId("plan-pay-card").textContent()));
    await old.done();
  },
  async owner() {
    const saved = { starter_url: null, growth_url: null, intelligence_url: null, pay_note: null };
    const t = await open("/owner/billing", { width: 1100, rpc: { owner_plan_payment_settings: (b) => b.new_settings ?? saved, is_owner: true, owner_record_payment: missing, owner_record_first_payment: { payment_record_id: "pay-1" }, owner_set_payment_tax: { success: true } } });
    const card = t.page.getByTestId("owner-plan-payment-settings");
    await card.waitFor({ timeout: 8000 });
    await card.getByLabel("Starter, $50 a month").fill("https://paypal.me/x");
    await card.getByRole("button", { name: "Save payment links" }).click();
    ok("a wrong link is refused before anything is sent", /Starter, \$50 a month: use a Stripe payment link/.test(await card.textContent()) && !t.calls.some((c) => c.body?.new_settings));
    await card.getByLabel("Starter, $50 a month").fill("https://buy.stripe.com/test_abc123");
    ok("a test link is pointed out", (await card.getByText("This is a Stripe test link").count()) === 1);
    await card.getByRole("button", { name: "Save payment links" }).click();
    await card.getByText("Saved. New clients see this right away.").waitFor();
    ok("the links are saved", t.calls.some((c) => c.body?.new_settings?.starter_url === "https://buy.stripe.com/test_abc123"));
    const pay = t.page.getByTestId("owner-first-payment");
    await pay.getByLabel("Amount received").fill("54.13");
    await pay.getByLabel(/sales tax/).fill("60");
    await pay.getByLabel("How it arrived").selectOption("Zelle");
    await pay.getByRole("button", { name: "Mark first payment received" }).click();
    ok("tax above the payment is refused before anything is sent", /must be less than the amount/.test(await pay.textContent()) && !t.calls.some((c) => /^owner_record_/.test(c.fn)));
    await pay.getByLabel(/sales tax/).fill("4.13");
    await t.shot("owner-billing");
    await pay.getByRole("button", { name: "Mark first payment received" }).click();
    await t.page.waitForTimeout(600);
    const tax = t.calls.find((c) => c.fn === "owner_set_payment_tax");
    ok("the payment and its tax are saved, after a clear question", tax?.body.target_payment_id === "pay-1" && tax.body.target_tax_amount === 4.13 && t.calls.some((c) => c.fn === "confirm" && c.body.includes("of which $4.13 is sales tax")));
    await t.done();
    const dated = await open("/owner/billing", { width: 1100, rpc: { is_owner: true, owner_record_payment: { success: true, next_payment_at: "2027-02-01T20:00:00Z" } } });
    const firstCard = dated.page.getByTestId("owner-first-payment");
    await firstCard.getByLabel("How it arrived").selectOption("Stripe payment link");
    await firstCard.getByLabel(/sales tax/).fill("4.13");
    await firstCard.getByRole("button", { name: "Mark first payment received" }).click();
    await dated.page.getByText("Next payment: February 1, 2027").waitFor({ timeout: 8000 }).catch(() => {});
    const first = dated.calls.find((c) => c.fn === "owner_record_payment");
    ok("with payment dates (draft 69) one call saves the payment, its tax and the next date", first?.body.payment_tax === 4.13 && first.body.payment_method === "Stripe payment link" && (await dated.page.getByText("Next payment: February 1, 2027").count()) === 1 && !dated.calls.some((c) => /owner_set_payment_tax|owner_record_first_payment/.test(c.fn)), JSON.stringify(first));
    await dated.done();
    const old = await open("/owner/billing", { width: 1100, rpc: { is_owner: true, owner_plan_payment_settings: missing } });
    await old.page.getByTestId("owner-first-payment").waitFor({ timeout: 8000 }).catch(() => {});
    ok("before the database update the payment links card stays hidden", (await old.page.getByTestId("owner-plan-payment-settings").count()) === 0 && (await old.page.getByTestId("owner-first-payment").count()) === 1);
    await old.done();
  },
};
await Promise.all(Object.entries(run).map(([name, part]) => part().catch((e) => ok(`${name} ran to the end`, false, e.message.split("\n").slice(0, 3).join(" ")))));
ok("no page errors", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll client basics checks passed.");
process.exit(failures ? 1 : 0);

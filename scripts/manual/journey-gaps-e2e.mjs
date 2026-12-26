// Real-browser check of the last walkthrough gaps (drafts 68 to 70) against a MOCKED Supabase: plan changes, payment dates, one-time amounts, and website changes that wait for a person.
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
const missing = { status: 404, body: { code: "PGRST202", message: "Could not find the function" } };
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const pageErrors = [];

async function open(path, { client, tables = {}, rpc = {}, width = 390 }) {
  const calls = []; const asked = [];
  const row = { id: "c1", business_name: "Dana Plumbing", status: "active", billing_status: "active", billing_provider: "manual", monthly_price: 50, notes: "", qa_only: false, auth_user_id: user.id, ...client };
  const ctx = await browser.newContext({ viewport: { width, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([s]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); }, [session]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(`${path}: ${e.message}`));
  page.on("dialog", (d) => { asked.push(d.message()); void d.accept(); });
  await page.route("**/{rest,auth,storage,functions}/v1/**", async (route) => {
    const url = route.request().url();
    let status = 200; let data = {};
    if (url.includes("/auth/")) data = url.includes("/user") ? user : {};
    else if (url.includes("/rpc/")) {
      const fn = url.split("/rpc/")[1].split("?")[0];
      const body = JSON.parse(route.request().postData() || "{}");
      calls.push({ fn, body });
      const answer = typeof rpc[fn] === "function" ? rpc[fn](body) : rpc[fn];
      if (answer?.status && answer.body) { status = answer.status; data = answer.body; } else data = answer ?? (/_page$|^owner_list_/.test(fn) ? [] : {});
    } else if (url.includes("/rest/")) {
      const one = (route.request().headers().accept || "").includes("pgrst.object");
      const table = url.split("/rest/v1/")[1].split("?")[0];
      const known = { clients: [row], projects: [{ id: "p1", client_id: "c1", website_status: "live" }], owner_users: [{ auth_user_id: user.id, id: "o1" }], ...tables };
      const found = typeof known[table] === "function" ? known[table]() : known[table];
      data = one ? found?.[0] ?? {} : found ?? [];
    }
    await route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(data) });
  });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  const shot = async (name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
  const last = (fn) => calls.filter((c) => c.fn === fn).at(-1)?.body;
  return { page, calls, asked, shot, last, done: () => ctx.close() };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const change = (more) => ({ id: "r1", request_code: "CHG-1", request_type: "content", title: "New phone", status: "needs_info", automation_plan: { question: "Which number should we show?" }, created_at: inDays(-1), preview_url: null, published_url: null, ...more });
const waiting = (more) => ({ id: "w1", request_code: "CHG-9", business_name: "Dana Plumbing", request_type: "content", title: "New phone", description: "Our phone is different now", status: "blocked", reason: "The client answered the question.", answers: [{ question: "Which number?", answer: "555 111 2222" }], created_at: inDays(-2), client_ready: true, site_built: true, build_running: false, ...more });

const run = {
  async clientChanges() {
    let answered = false;
    const rows = () => [change(answered ? { status: "blocked", automation_plan: { client_answers: [{ question: "Which number should we show?", answer: "555 111 2222" }] } } : {}), change({ id: "r2", title: "Another address", status: "cancelled", automation_plan: { client_note: "That address is taken." } })];
    const t = await open("/client/business/changes", { tables: { website_change_requests: rows }, rpc: { answer_current_client_change_request: () => { answered = true; return { success: true }; } } });
    const box = t.page.getByTestId("change-question");
    await box.waitFor({ timeout: 8000 }).catch(() => {});
    ok("the client reads our question and has a box to answer", (await box.count()) === 1 && /Which number should we show\?/.test(await box.textContent()));
    ok("the reason for a no is there, without inside words", (await t.page.getByText("That address is taken.").count()) === 1 && !/risk|Internal error/i.test(await t.page.locator("main").textContent()));
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("client-question");
    await box.getByRole("textbox").fill("555 111 2222");
    await box.getByRole("button", { name: "Send my answer" }).click();
    await t.page.getByText("Thank you. We go on with your change.").waitFor({ timeout: 8000 }).catch(() => {});
    ok("the answer is sent for this request", t.last("answer_current_client_change_request")?.answer_text === "555 111 2222" && t.last("answer_current_client_change_request")?.target_request_id === "r1");
    ok("the client is thanked", (await t.page.getByText("Thank you. We go on with your change.").count()) === 1);
    await t.done();
    const old = await open("/client/business/changes", { tables: { website_change_requests: [change()] }, rpc: { answer_current_client_change_request: missing } });
    await old.page.getByTestId("change-question").getByRole("textbox").fill("555 111 2222");
    await old.page.getByRole("button", { name: "Send my answer" }).click();
    await old.page.getByText("Your answer is with our team").waitFor({ timeout: 8000 }).catch(() => {});
    ok("before the database update the answer goes to the team as a message", /CHG-1: 555 111 2222/.test(old.last("send_client_portal_message")?.message_text ?? ""));
    await old.done();
  },
  async ownerChanges() {
    const center = { healthy_clients: 1, auto_retrying: 0, needs_owner_attention: 0, open_maintenance_alerts: 0, exceptions: [], generated_at: inDays(0) };
    const list = { owner_exception_center: center, owner_runtime_dispatch_incidents: { open_count: 0, incidents: [], generated_at: inDays(0) } };
    const t = await open("/owner/exceptions", { width: 1100, rpc: { ...list, is_owner: true, owner_waiting_change_requests: [waiting(), waiting({ id: "w2", title: "Redesign", request_type: "design", build_running: true, answers: [] })], owner_decide_change_request: { success: true, status: "queued" } } });
    const card = t.page.getByTestId("owner-change-requests");
    await card.waitFor({ timeout: 8000 }).catch(() => {});
    ok("the owner sees what waits, with the client's answer", (await card.count()) === 1 && /555 111 2222/.test(await card.textContent()));
    ok("the older redesign card is gone", (await t.page.getByText("Redesign requests waiting for you").count()) === 0);
    const busyOne = card.locator("article").nth(1);
    ok("while a build runs, updating is off and says why, answering still works", await busyOne.getByRole("button", { name: "Update their website" }).isDisabled() && await busyOne.getByRole("button", { name: "Say no" }).isEnabled() && /A build is running/.test(await busyOne.textContent()));
    const first = card.locator("article").first();
    await first.getByRole("button", { name: "Say no" }).click();
    await first.getByRole("button", { name: "Send my answer" }).click();
    ok("a no needs a reason", /few words for the client/.test(await first.textContent()) && !t.last("owner_decide_change_request"));
    await first.getByRole("button", { name: "Change these facts" }).click();
    await first.getByLabel("Phone number").fill("555 111 2222");
    await first.getByLabel(/Services to add/).fill("Hedges\nLawn");
    await t.shot("owner-changes");
    await first.getByRole("button", { name: "Update the website" }).click();
    await card.getByText("the update starts within a few minutes").waitFor({ timeout: 8000 }).catch(() => {});
    const sent = t.last("owner_decide_change_request");
    ok("only the filled in facts are sent", JSON.stringify(sent?.facts) === JSON.stringify({ contact_phone: "555 111 2222", add_services: ["Hedges", "Lawn"] }) && sent.decision === "apply", JSON.stringify(sent));
    await t.done();
    const phone = await open("/owner/exceptions", { rpc: { ...list, is_owner: true, owner_waiting_change_requests: [waiting()] } });
    await phone.page.getByTestId("owner-change-requests").getByRole("button", { name: "Change these facts" }).click();
    ok("phone width: nothing sticks out", await noSideScroll(phone.page));
    await phone.shot("owner-changes-phone");
    await phone.done();
    const old = await open("/owner/exceptions", { width: 1100, rpc: { ...list, is_owner: true, owner_waiting_change_requests: missing } });
    await old.page.getByText("Redesign requests waiting for you").waitFor({ timeout: 8000 }).catch(() => {});
    ok("before the database update the older card is still there", (await old.page.getByText("Redesign requests waiting for you").count()) === 1);
    await old.done();
  },
  async ownerPayments() {
    const rows = [
      { client_id: "c1", business_name: "Dana Plumbing", monthly_price: 50, billing_status: "active", next_payment_at: inDays(-3), pays_by_itself: false, last_paid_at: inDays(-33), one_time: [{ id: "f1", amount: 12.5, plan_name: "Growth" }] },
      { client_id: "c2", business_name: "Card Client", monthly_price: 100, billing_status: "active", next_payment_at: inDays(20), pays_by_itself: true, last_paid_at: null, one_time: [] }];
    let tries = 0;
    const t = await open("/owner/billing", { width: 1100, client: { billing_status: "past_due", billing_overdue_since: inDays(-2) }, rpc: { is_owner: true, owner_plan_payment_settings: missing, owner_payment_dates: rows,
      owner_record_payment: () => (tries++ === 0 ? { status: 400, body: { code: "P0001", message: "This client is cancelled. Bring them back first, then record the payment." } } : { success: true, next_payment_at: inDays(27) }), owner_set_next_payment: { success: true } } });
    const card = t.page.getByTestId("owner-payment-dates");
    await card.waitFor({ timeout: 8000 }).catch(() => {});
    ok("the owner sees who is late and who pays by card", /Was due/.test(await card.textContent()) && /Card payment expected/.test(await card.textContent()));
    ok("the old payment pop-up is replaced", (await t.page.getByRole("button", { name: "Record Payment + Restore" }).count()) === 0 && (await t.page.getByText('Record a payment under "Who pays when"').count()) === 1);
    const first = card.locator("article").first();
    await first.getByRole("button", { name: "Record a payment" }).click();
    await first.getByRole("button", { name: "Save this payment" }).click();
    ok("without a way it arrived nothing is sent", /how the money arrived/i.test(await first.textContent()) && !t.last("owner_record_payment"));
    await first.getByLabel("How it arrived").selectOption("Zelle");
    await first.getByLabel(/sales tax/).fill("4.13"); await first.getByLabel("Amount received").fill("54.13");
    await t.shot("owner-payments");
    await first.getByRole("button", { name: "Save this payment" }).click();
    await first.getByText("This client is cancelled").waitFor({ timeout: 8000 }).catch(() => {});
    const key = t.last("owner_record_payment")?.payment_key;
    ok("a refusal is shown in plain words and the form stays", (await first.getByText("This client is cancelled").count()) === 1);
    await first.getByRole("button", { name: "Save this payment" }).click();
    await card.getByText("they get a receipt").waitFor({ timeout: 8000 }).catch(() => {});
    const sent = t.last("owner_record_payment");
    ok("the payment is saved with its tax, and a second try keeps the same key", sent?.payment_amount === 54.13 && sent.payment_tax === 4.13 && sent.one_time_for_plan_change === null && Boolean(key) && sent.payment_key === key, JSON.stringify(sent));
    await first.getByRole("button", { name: /One-time \$12\.50 is paid/ }).click();
    await first.getByLabel("How it arrived").selectOption("Cash");
    ok("a one-time amount asks for no months", (await first.getByLabel("Months it pays for").count()) === 0);
    await first.getByRole("button", { name: "Save this payment" }).click();
    await t.page.waitForTimeout(500);
    ok("a one-time amount is saved as one, with a new key", t.last("owner_record_payment")?.one_time_for_plan_change === "f1" && t.last("owner_record_payment")?.payment_amount === 12.5 && t.last("owner_record_payment")?.payment_key !== key);
    await card.locator("article").nth(1).getByRole("button", { name: "Change the date" }).click();
    await card.getByLabel("Next payment on").fill("2027-02-01");
    await card.getByRole("button", { name: "Save the date" }).click();
    await t.page.waitForTimeout(500);
    ok("a date is saved and card clients stay card clients", t.last("owner_set_next_payment")?.next_payment_on === "2027-02-01" && t.last("owner_set_next_payment")?.client_pays_by_itself === true);
    await t.done();
    const old = await open("/owner/billing", { width: 1100, client: { billing_status: "past_due" }, rpc: { is_owner: true, owner_plan_payment_settings: missing, owner_payment_dates: missing } });
    await old.page.getByRole("button", { name: "Record Payment + Restore" }).waitFor({ timeout: 8000 }).catch(() => {});
    ok("before the database update the older button is still there", (await old.page.getByRole("button", { name: "Record Payment + Restore" }).count()) === 1 && (await old.page.getByTestId("owner-payment-dates").count()) === 0);
    await old.done();
  },
  async planChange() {
    const request = { id: "q1", client_id: "c1", current_product_family_id: "f1", current_product_tier_id: "t1", requested_product_family_id: "f1", requested_product_tier_id: "t2", requested_monthly_price: 100, one_time_change_fee: null, client_note: "More pages", owner_note: null, status: "pending_owner_review", owner_approval_request_id: "a1", created_at: inDays(-1), resolved_at: null };
    const t = await open("/owner/plan-changes", { width: 1100, client: { billing_due_at: inDays(15) }, tables: { client_plan_change_requests: [request], product_families: [{ id: "f1", name: "Terium-Business", slug: "business" }], product_family_tiers: [{ id: "t1", name: "Starter", tier_key: "starter", monthly_price: 50 }, { id: "t2", name: "Growth", tier_key: "growth", monthly_price: 100 }] }, rpc: { is_owner: true, resolve_client_plan_change: { status: "completed", message: "Plan changed." } } });
    await t.page.getByRole("button", { name: "Use this" }).click();
    await t.page.locator("#owner-note-q1").fill("Your new pages are online this week");
    await t.shot("owner-plan-change");
    await t.page.getByRole("button", { name: "Approve plan change" }).click();
    await t.page.getByText("change their monthly amount in Stripe too").waitFor({ timeout: 8000 }).catch(() => {});
    const fee = t.last("resolve_client_plan_change")?.one_time_fee;
    ok("the fair amount for the days left is one press away", fee === 25, String(fee));
    ok("the question before says the website changes too, and Stripe is not forgotten", /updated to what the new plan includes/.test(t.asked[0] ?? "") && (await t.page.getByText("change their monthly amount in Stripe too").count()) === 1);
    await t.done();
  },
  async clientBilling() {
    const t = await open("/client/billing", { client: { billing_due_at: inDays(4) }, rpc: { current_client_payment_options: { payment_due: true, amount: 50, plan_name: "Starter", reference: "TER-1", pay_note: "Zelle works too.", pay_url: null }, current_client_next_payment: { one_time: [{ id: "f1", amount: 12.5, plan_name: "Growth" }] },
      current_client_payment_receipts: [{ id: "ab12cd34-1", amount: 54.13, tax_amount: 4.13, currency: "USD", provider: "manual", paid_at: inDays(-26), kind: "plan", paid_until: inDays(4) }] } });
    await t.page.getByTestId("plan-pay-card").waitFor({ timeout: 8000 }).catch(() => {});
    ok("four days before the date the client sees what to pay and how", (await t.page.getByTestId("plan-pay-card").count()) === 1 && /Zelle works too/.test(await t.page.getByTestId("plan-pay-card").textContent()));
    ok("the one-time amount is shown with its cents", /\$12\.50 once/.test(await t.page.getByTestId("one-time-amounts").textContent()));
    ok("the next payment date is on the page", (await t.page.getByText(/Your next payment is on/).count()) === 1);
    await t.page.getByRole("button", { name: "Open receipt" }).click();
    ok("the receipt says until when it is paid", /Paid until/.test(await t.page.getByTestId("receipt-sheet").textContent()));
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("client-billing");
    await t.done();
    const calm = await open("/client/billing", { client: { billing_due_at: inDays(20) }, rpc: { current_client_next_payment: missing, current_client_payment_receipts: [] } });
    await calm.page.getByText(/Your next payment is on/).waitFor({ timeout: 8000 }).catch(() => {});
    ok("three weeks before there is nothing to pay", (await calm.page.getByTestId("plan-pay-card").count()) === 0 && (await calm.page.getByTestId("one-time-amounts").count()) === 0);
    await calm.done();
  },
};
await Promise.all(Object.entries(run).map(([name, part]) => part().catch((e) => ok(`${name} ran to the end`, false, e.message.split("\n").slice(0, 3).join(" ")))));
ok("no page errors", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll journey gap checks passed.");
process.exit(failures ? 1 : 0);

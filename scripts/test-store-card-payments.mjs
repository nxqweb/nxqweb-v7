// Offline test: card payments into the store's OWN Stripe account (migration 325 and the store-card-* functions; screens in src/).
// Everything runs against a PRETEND database and a PRETEND Stripe: no network, no real keys, no real money. This is not proof against the real Stripe.
import fs from "node:fs";
import crypto from "node:crypto";
import * as core from "../supabase/functions/_shared/store-card/core.ts";
import * as stripe from "../supabase/functions/_shared/store-card/stripe.ts";
import * as ui from "../src/lib/storeCard.ts";
import { canConfirmByHand, canConfirmLate, deliveryFromRow, holdMessage } from "../src/lib/orderDelivery.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const KEY = ["sk", "test", "PRETENDPRETEND1234"].join("_");
const LIVE = ["sk", "live", "PRETENDPRETEND1234"].join("_");
const HOOK = "pretend-signing-secret";
const PAY = "33333333-3333-4333-8333-333333333333";
const ORDER = "44444444-4444-4444-8444-444444444444";
const CLIENT = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "acct_PretendStore1";
const NOW = 1_800_000_000;
const config = (extra = {}) => ({ secretKey: KEY, liveAllowed: false, siteUrl: "https://stores.example.test", ...extra });

// ---- a pretend Stripe: remembers repeat-safe keys, holds sessions and refunds, checks every request like the real one would
function pretendStripe(opts = {}) {
  const log = []; const keys = new Map(); const sessions = new Map(); let refunded = 0; let account = opts.account ?? "active";
  const answer = (status, body) => ({ status, text: JSON.stringify(body) });
  const error = (status, code) => answer(status, { error: { type: "invalid_request_error", code, message: `secret-looking ${KEY}` } });
  async function send(request) {
    log.push(request);
    const forced = opts.on?.(request, log.length);
    if (forced === "down") throw new Error(`socket hang up ${KEY}`);
    if (forced) return forced;
    const url = new URL(request.url);
    const path = url.pathname;
    const repeat = request.headers["Idempotency-Key"];
    if (repeat && keys.has(repeat)) return keys.get(repeat);
    const done = (value) => { if (repeat) keys.set(repeat, value); return value; };
    if (path === "/v2/core/accounts") return done(answer(200, { id: ACCOUNT, livemode: false, configuration: { merchant: { capabilities: { card_payments: { status: "pending" } } } } }));
    if (path.startsWith("/v2/core/accounts/")) return answer(200, { id: path.split("/").pop(), livemode: false, configuration: { merchant: { capabilities: { card_payments: { status: account } } } } });
    // The real Stripe refuses settings it has removed (version 2026-09-30 and later), so the pretend one does too.
    if (path === "/v2/core/account_links" && /"configurations"/.test(request.body)) return error(400, "unknown_field");
    if (path === "/v2/core/account_links") return answer(200, { url: opts.linkUrl ?? `https://accounts.stripe.com/r/${ACCOUNT}#alu_test_1` });
    if (request.headers["Stripe-Account"] !== ACCOUNT) return error(403, "account_invalid");
    const form = new URLSearchParams(request.body);
    if (path === "/v1/checkout/sessions") {
      if ([...form.keys()].some((name) => name.startsWith("payment_method_types"))) return error(400, "parameter_unknown");
      let total = 0; for (let i = 0; form.has(`line_items[${i}][quantity]`); i += 1) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
      const id = `cs_test_Pretend${sessions.size + 1}`;
      sessions.set(id, { id, object: "checkout.session", mode: "payment", livemode: false, status: "open", payment_status: "unpaid", amount_total: total + (opts.wrongTotal ? 1 : 0), currency: form.get("line_items[0][price_data][currency]"),
        client_reference_id: form.get("client_reference_id"), payment_intent: null, url: opts.pageUrl ?? `https://checkout.stripe.com/c/pay/${id}` });
      return done(answer(200, sessions.get(id)));
    }
    const parts = path.split("/"); const session = sessions.get(parts[4]);
    if (session && parts[5] === "expire") { if (session.status !== "open") return error(400, "checkout_session_not_open"); session.status = "expired"; session.url = null; return answer(200, session); }
    if (session) return answer(200, session);
    if (path === "/v1/refunds" && request.method === "GET") return answer(200, { object: "list", has_more: false, data: opts.refunds ? opts.refunds() : refunded ? [{ id: "re_1", object: "refund", amount: refunded, status: "succeeded" }] : [] });
    if (path === "/v1/refunds") {
      const amount = Number(form.get("amount"));
      if (refunded + amount > 4498) return error(400, "charge_already_refunded");
      refunded += amount;
      return done(answer(200, { id: "re_1", object: "refund", status: "succeeded", amount, charge: { id: "ch_1", amount_refunded: refunded } }));
    }
    return error(404, "resource_missing");
  }
  const payNow = (id) => Object.assign(sessions.get(id), { status: "complete", payment_status: "paid", payment_intent: "pi_Pretend1", url: null });
  return { send, log, sessions, payNow, setAccount: (value) => { account = value; } };
}

// ---- a pretend database with the same rules as migration 325 (the real SQL is tested in its own regression test)
function pretendDb(opts = {}) {
  const row = { payment_id: PAY, order_id: ORDER, order_number: "CS-1", account_id: ACCOUNT, livemode: false, status: "none", session_id: null, amount_minor: 4498, currency: "USD", expires_at: NOW + 2700, email: "sam@synthetic.invalid",
    store_slug: "card-shop", replay: false, shipping_minor: 500, lines: [{ name: "Candle (Large)", unit_minor: 1999, quantity: 2 }], total: 44.98, ...opts.order };
  const acct = { client_id: CLIENT, qa_only: false, client_status: "active", store_name: "Card Shop", currency: "USD", account_id: null, livemode: null, status: "none", card_checkout_on: false, ...opts.account };
  const calls = []; let refunded = opts.refunded ?? 0; let bounces = 0; let intent = opts.intent ?? null;
  const note = (name, value) => { calls.push([name, value]); if (opts.fail === name) throw new Error("db down"); };
  const deps = (fake) => ({
    createOrder: async (input) => { note("createOrder", input); if (opts.refuse) return { ok: false, message: opts.refuse }; if (row.status === "none") row.status = "creating"; return { ok: true, order: { ...row } }; },
    websites: async (slug) => { note("websites", slug); return slug === row.store_slug ? opts.websites ?? [] : []; },
    sessionOpened: async (id, session) => { note("sessionOpened", session); row.session_id = session; row.status = "open"; return opts.notRecorded !== true; },
    paid: async (session, account) => {
      note("paid", session);
      if (account !== row.account_id || (row.session_id && row.session_id !== session.sessionId) || (!row.session_id && session.paymentId !== PAY)) return { ok: true, known: false };
      if (session.amountMinor !== row.amount_minor || session.currency !== row.currency) return { ok: false, known: true, reason: "payment_does_not_match" };
      row.status = "paid"; intent = session.intentId; return { ok: true, known: true };
    },
    closed: async (input) => { note("closed", input); if (input.accountId !== row.account_id) return { ok: true, known: false }; if (row.status === "paid") return { ok: false, known: true, reason: "already_paid" }; row.status = input.outcome; return { ok: true, known: true }; },
    lookup: async (slug, session) => { note("lookup", session); return slug === row.store_slug && session === row.session_id ? { ...row } : null; },
    account: async () => { note("account"); return opts.noClient ? null : { ...acct }; },
    saveAccount: async (client, id, live) => { note("saveAccount", id); Object.assign(acct, { account_id: id, livemode: live, status: "onboarding", card_checkout_on: true }); return { ...acct }; },
    accountStatus: async (id, status) => { note("accountStatus", status); acct.status = status; },
    switchCards: async (client, on) => { note("switchCards", on); acct.card_checkout_on = on; return { ...acct }; },
    refundStart: async (client) => { note("refundStart"); return client === CLIENT ? { payment_id: PAY, account_id: ACCOUNT, livemode: false, payment_intent_id: intent, status: row.status, currency: "USD", amount_minor: row.amount_minor, refunded_minor: refunded, attempt: bounces } : null; },
    refunded: async (account, id, total) => { note("refunded", total); if (row.status !== "paid") return { ok: false, known: true, reason: "not_paid" }; refunded = Math.max(refunded, total); return { ok: true, known: true, bounced_before: bounces > 0 }; },
    refundTotal: async (account, id, total) => { note("refundTotal", total); if (total < refunded) bounces += 1; refunded = total; return { ok: true, known: true }; },
    disputeClosed: async (account, id, lost, amount) => { note("disputeClosed", { lost, amount }); return { ok: true, known: true }; },
    problem: async (account, id, problem) => { note("problem", problem); return { ok: true, known: true }; },
    send: fake.send, nowSeconds: () => NOW,
  });
  return { deps, row, acct, calls, did: (name) => calls.filter(([n]) => n === name).length, refunded: () => refunded };
}
const world = (dbOpts, stripeOpts) => { const fake = pretendStripe(stripeOpts); const db = pretendDb(dbOpts); return { fake, db, deps: db.deps(fake) }; };
const basket = { slug: "card-shop", items: [], customer: {} };

// ---------------------------------------------------------------- starting a payment
{
  const w = world();
  const first = await core.startCardOrder(basket, w.deps, config());
  const request = w.fake.log[0]; const form = new URLSearchParams(request.body);
  check("a shopper gets Stripe's own payment page", first.ok && first.state === "pay" && first.url === "https://checkout.stripe.com/c/pay/cs_test_Pretend1" && w.db.row.status === "open", JSON.stringify(first));
  check("the payment is made inside the STORE's own Stripe account and no platform fee is asked", request.headers["Stripe-Account"] === ACCOUNT && !/application_fee|transfer_data|on_behalf_of/.test(request.body));
  check("the page shows each item and shipping, and they add up to the database's total", form.get("line_items[0][price_data][unit_amount]") === "1999" && form.get("line_items[0][quantity]") === "2" && form.get("line_items[1][price_data][product_data][name]") === "Shipping" && form.get("line_items[1][price_data][unit_amount]") === "500" && w.fake.sessions.get("cs_test_Pretend1").amount_total === 4498);
  check("only cards (with Apple Pay and Google Pay, without Link and its bank and Klarna choices), exact currency, no coupon codes, a receipt by email, and an end time", form.get("allowed_payment_method_types[0]") === "card" && !form.has("allowed_payment_method_types[1]") && form.get("wallet_options[link][display]") === "never" && form.get("adaptive_pricing[enabled]") === "false" && form.get("allow_promotion_codes") === "false" && form.get("payment_intent_data[receipt_email]") === "sam@synthetic.invalid" && Number(form.get("expires_at")) === NOW + 2700);
  check("the shopper comes back only to the platform's own address", form.get("success_url") === "https://stores.example.test/store/card-shop?card=done&session={CHECKOUT_SESSION_ID}" && form.get("cancel_url") === "https://stores.example.test/store/card-shop?card=back");
  const again = await core.startCardOrder(basket, w.deps, config());
  check("pressing pay twice gives the same page, never a second payment", again.ok && again.url === first.url && w.fake.sessions.size === 1);
  w.fake.payNow("cs_test_Pretend1"); w.db.row.status = "paid";
  check("a paid checkout cannot be paid again", (await core.startCardOrder(basket, w.deps, config())).reason === "already_paid");
}
// ---------------------------------------------------------------- coming back to the client's own website
{
  const HOME = "https://maple.example.com"; const ours = "https://stores.example.test/store/card-shop";
  const back = async (from, opts = { websites: [`${HOME}/`] }) => {
    const w = world(opts); const result = await core.startCardOrder({ ...basket, from }, w.deps, config());
    const form = new URLSearchParams(w.fake.log[0]?.body ?? ""); return { w, result, done: form.get("success_url"), left: form.get("cancel_url") };
  };
  const home = await back(HOME);
  check("a shopper who pays on the client's own website comes back to the shop there, paid or not", home.result.ok && home.done === `${HOME}/shop?card=done&session={CHECKOUT_SESSION_ID}` && home.left === `${HOME}/shop?card=back`, home.done);
  const strangers = ["https://evil.example", `${HOME}.evil.example`, "https://maple.example.com@evil.example", "https://evil.example/https://maple.example.com", "http://maple.example.com", `${HOME}:8443`, `${HOME}/other`, "https://abc123--maple.example.com", "https://www.maple.example.com", "null", "", "javascript:alert(1)"];
  const sent = []; for (const from of strangers) sent.push(await back(from));
  check("any address that is not on file for this client is ignored: the payment works and leads to our own address", sent.every((s) => s.result.ok && s.done === `${ours}?card=done&session={CHECKOUT_SESSION_ID}` && s.left === `${ours}?card=back`), strangers.filter((_, i) => !sent[i].done?.startsWith(`${ours}?`)).join());
  const none = await back(HOME, { websites: [] }); const odd = await back("https://evil.example", { websites: ["http://evil.example", "https://evil.example/page", "evil.example", null] });
  check("a client without a website, or with an address on file that is not a plain https one, gets our own address", none.done.startsWith(`${ours}?`) && odd.done.startsWith(`${ours}?`));
  const own = await back("https://stores.example.test", { fail: "websites" });
  check("on our own address nothing is looked up and nothing changed", own.result.ok && own.w.db.did("websites") === 0 && own.done.startsWith(`${ours}?`));
  const unread = await back(HOME, { fail: "websites" });
  check("the addresses cannot be read: try again, with no order made and no stock held", !unread.result.ok && unread.result.retry && unread.w.db.did("createOrder") === 0 && unread.w.fake.log.length === 0);
  const slow = world({ websites: [HOME] }, { on: (r, n) => (n === 1 ? "down" : null) });
  await core.startCardOrder({ ...basket, from: HOME }, slow.deps, config()); const retried = await core.startCardOrder({ ...basket, from: HOME }, slow.deps, config());
  check("the same checkout sent twice is word for word the same request to Stripe", retried.ok && slow.fake.log[0].body === slow.fake.log[1].body && slow.fake.log[0].headers["Idempotency-Key"] === slow.fake.log[1].headers["Idempotency-Key"]);
  check("only websites count: a store-only project has no shop page to come back to", core.websitesOnFile([{ production_url: HOME, github_repo: "maple-website" }, { production_url: "https://b.example.com", github_repo: "maple-storefront" }, { production_url: null, github_repo: "c" }, { production_url: "https://d.example.com", github_repo: null }]).join() === `${HOME},https://d.example.com`);
  const checkoutFunction = read("supabase/functions/store-card-checkout/index.ts"); const runtime = read("supabase/functions/_shared/store-card/runtime.ts");
  check("the function reads the address from the browser's own Origin line and the list only by this store's client", /from: req\.headers\.get\("origin"\)/.test(checkoutFunction) && !/body\??\.(from|site|return|origin)/.test(checkoutFunction) && /from\("commerce_storefronts"\)\.select\("client_id"\)\.eq\("store_slug", slug\)/.test(runtime) && /from\("project_deployment_configs"\)[^;]*\.eq\("client_id", store\.data\.client_id\)/.test(runtime));
}
{
  const w = world({}, { on: (r, n) => (n === 1 ? "down" : null) });
  const lost = await core.startCardOrder(basket, w.deps, config());
  check("no answer from Stripe: nothing is cancelled and trying again works with the same key", !lost.ok && lost.retry && w.db.did("closed") === 0 && (await core.startCardOrder(basket, w.deps, config())).ok && w.fake.log[0].headers["Idempotency-Key"] === w.fake.log[1].headers["Idempotency-Key"]);
}
{
  const w = world({}, { account: "restricted", on: (r) => (r.url.endsWith("/checkout/sessions") ? { status: 400, text: JSON.stringify({ error: { code: "account_invalid" } }) } : null) });
  const refused = await core.startCardOrder(basket, w.deps, config());
  check("Stripe says no: the stock is freed at once and the store's card button is re-checked", !refused.ok && !refused.retry && w.db.row.status === "failed" && w.db.acct.status === "restricted");
}
{
  const wrong = world({}, { wrongTotal: true });
  const elsewhere = world({}, { pageUrl: "https://checkout.stripe.com.evil.test/pay" });
  const unsaved = world({ notRecorded: true });
  const sum = world({ order: { amount_minor: 4499 } });
  const results = [];
  for (const w of [wrong, elsewhere, unsaved, sum]) results.push(await core.startCardOrder(basket, w.deps, config()));
  check("no page is handed out when the total is off, the address is not Stripe's, the page was not recorded, or the lines do not add up", results.every((r) => !r.ok) && sum.fake.log.every((r) => !r.url.endsWith("/checkout/sessions")), JSON.stringify(results));
  const words = await core.startCardOrder(basket, world({ refuse: "Candle does not have enough available stock." }).deps, config());
  check("the store's own refusal reaches the shopper, a database fault does not", words.message === "Candle does not have enough available stock." && (await core.startCardOrder(basket, world({ fail: "createOrder" }).deps, config())).message === undefined);
}
check("a live key is refused until live payments are switched on, and odd keys and addresses never start", (await core.startCardOrder(basket, world().deps, config({ secretKey: LIVE }))).reason === "live_mode_not_allowed" && (await core.startCardOrder(basket, world().deps, config({ secretKey: "nope" }))).reason === "stripe_key_missing_or_malformed" && (await core.startCardOrder(basket, world().deps, config({ siteUrl: "http://x.test" }))).reason === "site_address_invalid" && (await core.startCardOrder({ ...basket, slug: "../x" }, world().deps, config())).reason === "store_invalid");

// ---------------------------------------------------------------- Stripe's own changes (version 2026-09-30 and later)
{
  const link = JSON.parse(stripe.buildAccountLinkRequest(KEY, { accountId: ACCOUNT, returnUrl: "https://stores.example.test/a", refreshUrl: "https://stores.example.test/b" }).body);
  check("the sign-up link request names no configurations, which Stripe now refuses", !("configurations" in link.use_case.account_onboarding) && link.use_case.account_onboarding.collection_options.fields === "eventually_due");
  const answer = { status: 200, text: JSON.stringify({ id: ACCOUNT, livemode: false, configuration: { merchant: { capabilities: { card_payments: { status: "rejected" } } } } }) };
  check("an account Stripe has rejected is shown as restricted, never as still signing up", stripe.readAccount(answer, "test").status === "restricted");
}

// ---------------------------------------------------------------- coming back
const opened = async (dbOpts, stripeOpts) => { const w = world(dbOpts, stripeOpts); await core.startCardOrder(basket, w.deps, config()); return w; };
const mine = { slug: "card-shop", sessionId: "cs_test_Pretend1" };
{
  const w = await opened(); w.fake.payNow(mine.sessionId);
  const done = await core.checkCardOrder(mine, w.deps, config());
  check("coming back after paying works even when Stripe's signal is late", done.ok && done.state === "paid" && done.order_number === "CS-1" && done.total === 44.98 && w.db.row.status === "paid");
  check("the shopper's answer holds no email, account or lines", !/synthetic|acct_|Candle/.test(JSON.stringify(done)));
}
{
  const w = await opened();
  const left = await core.leaveCardOrder(mine, w.deps, config());
  check("leaving closes Stripe's page first, then frees the stock", left.state === "closed" && w.fake.sessions.get(mine.sessionId).status === "expired" && w.db.row.status === "cancelled");
  check("the next try after leaving starts fresh", (await core.startCardOrder(basket, w.deps, config())).reason === "start_again");
}
{
  // The order was saved, Stripe was never reached, and the shopper presses pay again much later: too late for that checkout's page.
  const late = world({ order: { expires_at: NOW + 30 * 60 } });
  const answer = await core.startCardOrder(basket, late.deps, config());
  check("a checkout saved long ago without a page frees its stock and starts fresh, without asking Stripe for one", answer.reason === "start_again" && late.db.row.status === "failed" && late.fake.log.length === 0);
  const inTime = world({ order: { expires_at: NOW + 40 * 60 } });
  check("a retry a few minutes later still gets the same checkout's page", (await core.startCardOrder(basket, inTime.deps, config())).state === "pay");
}
{
  const w = await opened(); w.fake.payNow(mine.sessionId);
  const left = await core.leaveCardOrder(mine, w.deps, config());
  check("pressing Back right after paying still ends as paid, never as cancelled", left.state === "paid" && w.db.did("closed") === 0 && w.db.row.status === "paid", JSON.stringify(left));
}
{
  const w = await opened({}, { on: (r) => (r.url.endsWith("/expire") ? "down" : null) });
  const left = await core.leaveCardOrder(mine, w.deps, config());
  check("if Stripe cannot be reached the items stay held (the page might still be paid)", !left.ok && left.retry && w.db.did("closed") === 0 && w.db.row.status === "open");
  check("somebody else's store or a made-up session finds nothing", (await core.checkCardOrder({ ...mine, slug: "other" }, w.deps, config())).reason === "not_found" && (await core.checkCardOrder({ ...mine, sessionId: "cs_test_Guess1" }, w.deps, config())).reason === "not_found" && (await core.leaveCardOrder({ ...mine, sessionId: "x" }, w.deps, config())).reason === "not_found");
}

// ---------------------------------------------------------------- Stripe's signed signal
const sign = (raw, at = NOW, secret = HOOK) => `t=${at},v1=${crypto.createHmac("sha256", secret).update(`${at}.${raw}`).digest("hex")}`;
const event = (type, object, extra = {}) => JSON.stringify({ id: "evt_1", type, account: ACCOUNT, livemode: false, data: { object }, ...extra });
const post = (raw, deps, signature = sign(raw)) => core.handleStoreEvent({ raw, signature, webhookSecret: HOOK }, deps, config());
{
  const w = await opened(); const session = w.fake.payNow(mine.sessionId);
  const raw = event("checkout.session.completed", session);
  const bad = await Promise.all([post(raw, w.deps, sign(raw, NOW, "other")), post(raw, w.deps, sign(raw, NOW - 301)), post(raw, w.deps, ""), post(raw.replace("4498", "1"), w.deps, sign(raw)), core.handleStoreEvent({ raw, signature: sign(raw, NOW, ""), webhookSecret: "" }, w.deps, config())]);
  check("a wrong, old, missing or reused signature changes nothing", bad.every((r) => r.status === 400) && w.db.did("paid") === 0);
  check("a signed payment marks the order paid, and the same news twice is fine", (await post(raw, w.deps)).result === "paid" && w.db.row.status === "paid" && (await post(raw, w.deps)).status === 200);
  check("the store's other Stripe sales, other accounts and other modes are ignored politely", (await post(event("checkout.session.completed", { ...session, id: "cs_test_Theirs1", client_reference_id: null }), w.deps)).result === "not_ours" && (await post(event("checkout.session.completed", session, { account: undefined }), w.deps)).result === "not_a_store_account_event" && (await post(event("checkout.session.completed", session, { livemode: true }), w.deps)).result === "other_mode" && (await post(event("customer.created", { id: "cus_1" }), w.deps)).status === 200);
  check("a refund, a dispute and a bounced refund made in Stripe itself are recorded too", (await post(event("charge.refunded", { payment_intent: "pi_Pretend1", amount_refunded: 1000 }), w.deps)).result === "refunded" && w.db.refunded() === 1000 && (await post(event("charge.dispute.created", { payment_intent: "pi_Pretend1" }), w.deps)).result === "problem" && (await post(event("refund.failed", { payment_intent: "pi_Pretend1" }), w.deps)).result === "problem");
  check("a store that disconnects Stripe stops offering cards", (await post(event("account.application.deauthorized", { id: "ca_1" }), w.deps)).result === "disconnected" && w.db.acct.status === "disconnected");
}
{
  const w = await opened({ account: { account_id: ACCOUNT, status: "ready" } }, { account: "restricted" });
  check("when Stripe says an account changed, Stripe is asked how it stands and that is saved", (await post(event("account.updated", { id: ACCOUNT, charges_enabled: true }), w.deps)).result === "account_checked" && w.db.acct.status === "restricted");
  const down = world({}, { on: () => "down" }); const theirs = world({}, { on: () => ({ status: 403, text: "{}" }) });
  check("no answer from Stripe means ask again later; an account that is not ours is left alone", (await post(event("account.updated", { id: ACCOUNT }), down.deps)).status === 500 && (await post(event("account.updated", { id: ACCOUNT }), theirs.deps)).status === 200 && theirs.db.did("accountStatus") === 0);
}
{
  // Refunded in full, the refund comes back, and the client sends it again.
  let list = [{ amount: 4498, status: "succeeded" }]; let tries = 0;
  const w = world({ order: { status: "paid" }, intent: "pi_Pretend1" }, { refunds: () => list, on: (r) => (r.method === "POST" && r.url.endsWith("/v1/refunds") ? (tries += 1, { status: 200, text: JSON.stringify({ id: `re_${tries}`, object: "refund", status: "succeeded", charge: { id: "ch_1", amount_refunded: 4498 } }) }) : null) });
  const ask = () => core.refundOrder({ clientId: CLIENT, orderId: ORDER, amountMinor: null }, w.deps, config());
  const first = await ask();
  list = [{ amount: 4498, status: "failed" }];
  const bounced = await post(event("refund.failed", { payment_intent: "pi_Pretend1" }), w.deps);
  check("a refund that bounces puts the money back on the order, so it can be refunded again", first.ok && bounced.status === 200 && w.db.refunded() === 0);
  await post(event("charge.refunded", { payment_intent: "pi_Pretend1", amount_refunded: 4498 }), w.deps);
  check("late news about the bounced refund does not count it again", w.db.refunded() === 0);
  list = [{ amount: 4498, status: "failed" }, { amount: 4498, status: "pending" }];
  const second = await ask();
  const keys = w.fake.log.filter((r) => r.method === "POST").map((r) => r.headers["Idempotency-Key"]);
  check("the second try is a new refund with its own key, and the total comes from the list", second.ok && second.full && new Set(keys).size === 2 && w.db.refunded() === 4498, JSON.stringify([second, keys]));
  const unread = world({ order: { status: "paid" }, intent: "pi_Pretend1", refunded: 4498 }, { on: (r) => (r.method === "GET" ? "down" : null) });
  check("if Stripe cannot be asked for the real total, the news is sent again later", (await post(event("refund.failed", { payment_intent: "pi_Pretend1" }), unread.deps)).status === 500 && unread.db.refunded() === 4498);
  check("a longer list than one page is never guessed", !stripe.readRefundList({ status: 200, text: JSON.stringify({ data: [], has_more: true }) }).ok);
}
{
  const w = await opened({ order: { status: "paid" }, intent: "pi_Pretend1" });
  await post(event("charge.dispute.closed", { payment_intent: "pi_Pretend1", status: "lost", amount: 4498 }), w.deps);
  await post(event("charge.dispute.closed", { payment_intent: "pi_Pretend1", status: "won", amount: 4498 }), w.deps);
  check("a closed dispute is recorded as lost or kept", JSON.stringify(w.db.calls.filter(([n]) => n === "disputeClosed").map(([, v]) => v)) === JSON.stringify([{ lost: true, amount: 4498 }, { lost: false, amount: 4498 }]));
}
{
  const w = await opened(); const session = w.fake.sessions.get(mine.sessionId);
  check("finished but not paid does not count as paid", (await post(event("checkout.session.completed", { ...session, status: "complete" }), w.deps)).result === "session_not_settled" && w.db.did("paid") === 0);
  check("a wrong amount is flagged, not paid", (await post(event("checkout.session.completed", { ...session, payment_status: "paid", payment_intent: "pi_Pretend1", amount_total: 1 }), w.deps)).result === "payment_does_not_match" && w.db.row.status === "open");
  check("a page that ran out frees the stock", (await post(event("checkout.session.expired", session), w.deps)).result === "closed" && w.db.row.status === "expired");
  check("news about a refund before the payment was saved is asked for again", (await post(event("charge.refunded", { payment_intent: "pi_Pretend1", amount_refunded: 5 }), w.deps)).status === 500);
  const broken = world({ fail: "paid" });
  check("if saving fails Stripe is asked to send it again", (await post(event("checkout.session.completed", { ...session, payment_status: "paid", payment_intent: "pi_Pretend1" }), broken.deps)).status === 500);
}

// ---------------------------------------------------------------- the client's account and refunds
{
  const w = world();
  const go = await core.connectAccount({ clientId: CLIENT, email: "Owner@Synthetic.invalid" }, w.deps, config());
  const made = JSON.parse(w.fake.log[0].body);
  check("connecting makes the client's own full Stripe account: Stripe bills them and carries the risk", go.ok && go.url.startsWith("https://accounts.stripe.com/") && made.dashboard === "full" && made.defaults.responsibilities.fees_collector === "stripe" && made.defaults.responsibilities.losses_collector === "stripe" && made.configuration.merchant.capabilities.card_payments.requested === true);
  check("connecting again reuses the account", (await core.connectAccount({ clientId: CLIENT, email: "owner@synthetic.invalid" }, w.deps, config())).ok && w.db.did("saveAccount") === 1);
  w.fake.setAccount("pending"); const waiting = await core.refreshAccount({ clientId: CLIENT }, w.deps, config());
  w.fake.setAccount("active"); const ready = await core.refreshAccount({ clientId: CLIENT }, w.deps, config());
  check("coming back from Stripe is not enough: only Stripe's own yes turns cards on", waiting.status === "onboarding" && ready.status === "ready" && w.db.acct.status === "ready");
  check("test shops for quality checks and closed clients cannot connect", (await core.connectAccount({ clientId: CLIENT, email: "a@b.co" }, world({ account: { qa_only: true } }).deps, config())).reason === "client_not_allowed" && (await core.connectAccount({ clientId: CLIENT, email: "a@b.co" }, world({ account: { client_status: "archived" } }).deps, config())).reason === "client_not_allowed");
  check("a sign-up address that is not Stripe's is thrown away", !(await core.connectAccount({ clientId: CLIENT, email: "a@b.co" }, world({}, { linkUrl: "https://accounts.stripe.com.evil.test/r/1" }).deps, config())).ok);
  const testing = await core.refreshAccount({ clientId: CLIENT }, world({ account: { account_id: ACCOUNT, livemode: true, status: "ready" } }).deps, config());
  check("an account from the other mode counts as not connected", testing.ok && testing.status === "none");
}
{
  const paidWorld = (extra) => world({ order: { status: "paid" }, intent: "pi_Pretend1", ...extra });
  const ask = (w, amountMinor, clientId = CLIENT, orderId = ORDER) => core.refundOrder({ clientId, orderId, amountMinor }, w.deps, config());
  const w = paidWorld();
  const part = await ask(w, 1000); const form = new URLSearchParams(w.fake.log[0].body);
  check("a part refund sends exactly that amount from the store's account and is recorded", part.ok && !part.full && form.get("amount") === "1000" && w.fake.log[0].headers["Stripe-Account"] === ACCOUNT && w.db.refunded() === 1000);
  const rest = await ask(w, null);
  check("an empty amount refunds what is left", rest.ok && rest.full && new URLSearchParams(w.fake.log[1].body).get("amount") === "3498" && w.db.refunded() === 4498);
  check("nothing more can be sent back after that", (await ask(w, null)).reason === "already_refunded" && w.fake.log.length === 2);
  const bad = paidWorld(); const refused = [await ask(bad, 4499), await ask(bad, 0), await ask(bad, 1.5), await ask(bad, -1), await ask(bad, null, "99999999-1111-4111-8111-111111111111"), await ask(bad, null, CLIENT, "x"), await ask(world({ intent: null, order: { status: "open" } }), null)];
  check("too much, odd amounts, another client's order and unpaid orders never reach Stripe", refused.every((r) => !r.ok) && bad.fake.log.length === 0);
  const slow = paidWorld({}); let n = 0; const real = slow.deps.send; slow.deps.send = async (r) => { n += 1; const a = await real(r); if (n === 1) throw new Error("lost"); return a; };
  const lost = await ask(slow, 1000); const retry = await ask(slow, 1000);
  check("a lost answer and a second press refund the customer once", !lost.ok && lost.retry && retry.ok && slow.db.refunded() === 1000);
  check("refund sent but not saved is said honestly", (await ask(paidWorld({ fail: "refunded" }), null)).reason === "refunded_not_saved");
}
{
  const w = world({}, { on: () => ({ status: 401, text: JSON.stringify({ error: { message: `Invalid API Key ${KEY}`, code: KEY } }) }) });
  const out = JSON.stringify([await core.startCardOrder(basket, w.deps, config()), await core.connectAccount({ clientId: CLIENT, email: "a@b.co" }, w.deps, config()), await core.startCardOrder(basket, world({}, { on: () => "down" }).deps, config())]);
  check("the secret key never shows in an answer, a body or an address", !out.includes("PRETEND") && w.fake.log.every((r) => !String(r.body).includes(KEY) && !r.url.includes(KEY)));
  check("every request names a released Stripe version", w.fake.log.every((r) => /^\d{4}-\d{2}-\d{2}\.[a-z]+$/.test(r.headers["Stripe-Version"]) && !/preview/.test(r.headers["Stripe-Version"])));
  check("Stripe pages only", stripe.readAccountLink({ status: 200, text: '{"url":"http://accounts.stripe.com/x"}' }).ok === false);
}

// ---------------------------------------------------------------- the store page
check("the card button shows only when the store says so", ui.cardModeFrom("live") === "live" && ui.cardModeFrom("test") === "test" && ui.cardModeFrom(undefined) === "off" && ui.cardModeFrom(true) === "off");
check("the page itself also refuses to leave for anything but Stripe", ui.readCardAnswer({ ok: true, state: "pay", session_id: "cs_test_abcd", url: "https://checkout.stripe.com/c/1" }).kind === "pay" && ["https://checkout.stripe.com.evil.test/", "http://checkout.stripe.com/", "javascript:alert(1)", "https://a@checkout.stripe.com/", null].every((url) => ui.readCardAnswer({ ok: true, state: "pay", session_id: "cs_test_abcd", url }).kind === "error"));
check("every refusal becomes one clear sentence with no codes in it", ["off", "broken", "order_not_saved", "too_many", "already_paid", "payment_needs_a_person", "mode_mismatch", "weird_code"].every((reason) => { const a = ui.readCardAnswer({ ok: false, reason }); return a.kind === "error" && a.message.length > 20 && !/_/.test(a.message); }) && ui.readCardAnswer({ ok: false, reason: "start_again" }).kind === "again" && ui.readCardAnswer(null).kind === "error");
check("a stock refusal is recognised so the cart can be refitted", ui.readCardAnswer({ ok: false, reason: "order_refused", message: "Candle does not have enough available stock." }).stock === true);
{
  const refusal = (message) => ui.readCardAnswer({ ok: false, reason: "order_refused", message });
  check("a product with card in its name that sells out is a stock message, not a card problem", ["Birthday Card Set does not have enough available stock.", "Blue Cardigan does not have enough available stock."].every((m) => refusal(m).stock && /stock/.test(refusal(m).message)));
  check("a total that is too small says so, and a store that stopped taking cards says that", /too small/.test(refusal("This order total cannot be paid by card.").message) && /not available right now/.test(refusal("This store is not taking card payments right now.").message));
}
const saved = ui.serializePendingCard("cs_test_abcd", 1000, true);
check("what this tab remembers survives a reload, runs out after a day, and holds only the session", ui.restorePendingCard(saved, 2000)?.finished === true && ui.restorePendingCard(saved, 1000 + 25 * 3_600_000) === null && ui.restorePendingCard("{", 1) === null && ui.restorePendingCard('{"session":"x","at":1}', 2) === null && Object.keys(JSON.parse(saved)).join() === "session,at,finished");
check("the address is cleaned after coming back and filters stay", ui.finishedOnStripe("?card=done&session=cs_test_abcd&q=a").session === "cs_test_abcd" && !ui.finishedOnStripe("?card=back").finished && ui.withoutCardParam("?q=a&card=done&session=cs_test_abcd") === "?q=a" && ui.withoutCardParam("?session=x") === "?session=x");
const page = read("src/pages/PublicCommerceStorefront.tsx"); const checkout = read("src/components/store/StoreCheckout.tsx"); const hook = read("src/lib/useStoreCard.ts");
check("the shopper is told who gets the money, that this page never sees the card, and when it is only a test", /The money goes straight to \{props\.storeName\}/.test(checkout) && /never sees your card/.test(checkout) && /No real money moves and real cards are refused/.test(checkout));
check("the cart is emptied only after the payment is confirmed, and an unclear payment says do not pay again", /if \(cardPaid && cartReady\) \{ setCart\(\[\]\)/.test(page) && /Please do not pay again/.test(page) && /event\.persisted/.test(hook));
check("other ways to pay stay available as a quiet link under the one card button", /onOtherWay=\{\(\) => void placeOrder\(true\)\}/.test(page) && /className="store-quiet" type="button" disabled=\{busy \|\| props\.waiting\} onClick=\{props\.onOtherWay\}>Use \{props\.otherWays\} instead/.test(checkout) && (checkout.match(/store-pay/g) || []).length === 1 && /cardMode !== "off" && !byLink/.test(page));

// ---------------------------------------------------------------- the portal
const cardRow = (card, extra = {}) => deliveryFromRow({ payment_provider: "stripe_checkout", metadata: { card_payment: card }, reservation_expires_at: "2030-01-01T00:00:00Z", ...extra });
const open = { payment_status: "unpaid", fulfillment_status: "new", is_test: false };
check("nobody confirms a card order by hand, before or after its hold", !canConfirmByHand(open, cardRow({ status: "open" })) && !canConfirmByHand({ ...open, payment_status: "pending" }, cardRow({ status: "open" })) && !canConfirmByHand(open, undefined) && !canConfirmLate({ ...cardRow({ status: "expired" }), released: true }, false, false, true) && holdMessage(cardRow({ status: "open" }), false, 0, String, false) === "");
check("orders paid by link are confirmed as before", canConfirmByHand({ ...open, payment_status: "pending" }, deliveryFromRow({ payment_provider: "direct_link_manual_confirmation" })) && !canConfirmByHand({ ...open, payment_status: "refunded", fulfillment_status: "refunded" }, undefined));
check("a card order explains itself", /Paid by card/.test(ui.cardOrderNote(cardRow({ status: "paid", refunded: 0 }).card, "$0")) && /\$10 refunded/.test(ui.cardOrderNote(cardRow({ status: "paid", refunded: 10 }).card, "$10")) && /sold out/.test(ui.cardOrderNote(cardRow({ status: "paid", sold_out: "Candle" }).card, "")) && /disputed/.test(ui.cardOrderNote(cardRow({ status: "paid", problem: "disputed" }).card, "")) && /does not count as a sale/.test(ui.cardOrderNote(cardRow({ status: "paid", problem: "dispute_lost" }).card, "")) && deliveryFromRow({}).card === null);
check("refund amounts are read to the cent and odd text is refused", ui.toMinorUnits("12.50", "USD") === 1250 && ui.toMinorUnits("$12.5", "USD") === 1250 && ui.toMinorUnits("500", "JPY") === 500 && ["", "0", "1.234", "1e3", "-5", "abc", "12.5x"].every((t) => ui.toMinorUnits(t, "USD") === null) && ui.toMinorUnits("1.5", "JPY") === null && ui.toMinorUnits("0.29", "USD") === 29 && ui.toMinorUnits("1.15", "USD") === 115);
const refund = read("src/components/OrderRefund.tsx"); const connect = read("src/components/StoreCardPaymentsCard.tsx"); const live = read("src/pages/ClientCommerceLiveStore.tsx");
check("a refund always asks first and says it cannot be undone", /window\.confirm\(`Refund \$\{words\}/.test(refund) && /cannot be undone/.test(refund));
check("saving an open store keeps it open, and only Close store closes it", /action === "save" && wasOpen/.test(live) && /data\.status === "active" \? "Save changes" : "Save private draft"/.test(live) && /save\("close"\)/.test(live) && /store-still-closed/.test(connect));
check("a store nobody can pay says so before the form", /const cannotPay = /.test(page) && /const canOrder = orderMode\.mode !== "menu" && !closed;/.test(page));
check("the connect card is hidden on a database without card payments and never asks for a key", /cardAccount && orderMode !== "email"/.test(live) && !/<input/.test(connect) && /We never see them/.test(connect));

// ---------------------------------------------------------------- the functions as they are deployed
const dir = "supabase/functions";
const manifest = read("scripts/edge-function-manifest.mjs"); const settings = read("supabase/config.toml");
const names = ["store-card-checkout", "store-card-account", "store-card-webhook"];
const gate = { "store-card-checkout": ["false", "public-visitor-limit"], "store-card-account": ["true", "client-jwt"], "store-card-webhook": ["false", "stripe-signature"] };
check("the three functions are in the manifest and the settings with the right front door", names.every((name) => manifest.includes(`entry("${name}", ${gate[name][0]}, "${gate[name][1]}")`) && settings.includes(`[functions.${name}]\nverify_jwt = ${gate[name][0]}\n`)));
check("each function answers 503 until its switch is on, before it reads a key or the database", names.every((name) => { const text = read(`${dir}/${name}/index.ts`); const serve = text.slice(text.indexOf("Deno.serve")); return serve.indexOf("!switchedOn()") > 0 && serve.indexOf("!switchedOn()") < serve.indexOf("adminClient()"); }));
check("the client is taken from the sign-in, the public function limits each visitor, and no function logs", /eq\("auth_user_id", user\.id\)/.test(read(`${dir}/store-card-account/index.ts`)) && !/body\??\.client/.test(read(`${dir}/store-card-account/index.ts`)) && /nxq_reserve_ingress_capacity/.test(read(`${dir}/store-card-checkout/index.ts`)) && ["_shared/store-card/core.ts", "_shared/store-card/stripe.ts", "_shared/store-card/runtime.ts", ...names.map((n) => `${n}/index.ts`)].every((f) => !/console\./.test(read(`${dir}/${f}`))));
const later = fs.readdirSync(new URL("../supabase/migrations/", import.meta.url)).find((name) => name.endsWith("_store_card_safety.sql"));
const sql = read("supabase/migrations/325_store_card_payments.sql") + read(later ? `supabase/migrations/${later}` : "docs/drafts/migrations/48_store_card_safety.sql");
const used = [...read(`${dir}/_shared/store-card/runtime.ts`).matchAll(/(?:call|callIfThere|rpc)\("(store_card_[a-z_]+)", \{([^}]*)\}/g)].map((m) => [m[1], [...m[2].matchAll(/([a-z_]+):/g)].map((a) => a[1])]);
check("every database call matches a function and its argument names in migration 325 or the safety migration", used.length === 14 && used.every(([name, args]) => { const found = new RegExp(`function public\\.${name}\\(([^)]*)\\)`).exec(sql); return found && args.length === found[1].split(",").length && args.every((a) => new RegExp(`\\b${a} `).test(found[1])); }), JSON.stringify(used.map((u) => u[0])));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll store card payment checks passed (offline, pretend Stripe).");
process.exit(failures ? 1 : 0);

// The steps of store card payments. Every outside thing (database, Stripe, clock) is passed in, so all of it runs in the offline test against a PRETEND
// database and a PRETEND Stripe. No environment reads, no logging, no network here.
//
// The one rule behind every step: the database decides the price and who may be paid, Stripe decides whether money moved, and this code only carries messages
// between them. When an answer is unclear nothing is guessed: the order stays as it is and the same request can safely be sent again.
import {
  buildAccountLinkRequest, buildAccountReadRequest, buildAccountRequest, buildRefundListRequest, buildRefundRequest, buildSessionExpireRequest, buildSessionReadRequest, buildSessionRequest,
  readAccount, readAccountLink, readEvent, readKeyMode, readRefund, readRefundList, readSession, sessionPattern, signatureOk,
  type KeyMode, type SessionFacts, type StripeAnswer, type StripeRequest,
} from "./stripe.ts";
import { siteOrigin } from "../search-files.mjs";

export type CardOrder = {
  payment_id: string; order_id: string; order_number: string; account_id: string; livemode: boolean; status: string; session_id: string | null; amount_minor: number; currency: string;
  expires_at: number; email: string; store_slug: string; replay: boolean; shipping_minor: number; lines: { name: string; unit_minor: number; quantity: number }[]; total?: number;
};
export type AccountRow = { client_id: string; qa_only: boolean; client_status: string; store_name: string | null; currency: string; account_id: string | null; livemode: boolean | null; status: string; card_checkout_on: boolean };
export type RefundRow = { payment_id: string; account_id: string; livemode: boolean; payment_intent_id: string | null; status: string; currency: string; amount_minor: number; refunded_minor: number; attempt?: number };
type Outcome = { ok: boolean; known?: boolean; reason?: string; bounced_before?: boolean };

export type Deps = {
  // message is set only when the database refused on purpose, with words meant for the shopper
  createOrder: (input: { slug: string; items: unknown; customer: unknown; live: boolean }) => Promise<{ ok: true; order: CardOrder } | { ok: false; message: string }>;
  // The website addresses on file for the client who owns this store. Only our own functions write them; no client and no shopper can.
  websites: (slug: string) => Promise<string[]>;
  sessionOpened: (paymentId: string, sessionId: string) => Promise<boolean>;
  paid: (session: SessionFacts, accountId: string) => Promise<Outcome>;
  closed: (input: { paymentId: string | null; sessionId: string | null; accountId: string; outcome: "expired" | "cancelled" | "failed" }) => Promise<Outcome>;
  lookup: (slug: string, sessionId: string) => Promise<CardOrder | null>;
  account: (clientId: string) => Promise<AccountRow | null>;
  saveAccount: (clientId: string, accountId: string, live: boolean) => Promise<AccountRow>;
  accountStatus: (accountId: string, status: "onboarding" | "ready" | "restricted" | "disconnected") => Promise<void>;
  switchCards: (clientId: string, on: boolean) => Promise<AccountRow>;
  refundStart: (clientId: string, orderId: string) => Promise<RefundRow | null>;
  refunded: (accountId: string, intentId: string, totalMinor: number) => Promise<Outcome>;
  // The exact total Stripe reports, which can also be LOWER than before (a refund that bounced).
  refundTotal: (accountId: string, intentId: string, totalMinor: number) => Promise<Outcome>;
  disputeClosed: (accountId: string, intentId: string, lost: boolean, amountMinor: number) => Promise<Outcome>;
  problem: (accountId: string, intentId: string, problem: "disputed" | "refund_failed") => Promise<Outcome>;
  // Sends one request to Stripe. Resolves on any HTTP answer; may throw on a network failure.
  send: (request: StripeRequest) => Promise<StripeAnswer>;
  nowSeconds: () => number;
};
export type Config = { secretKey: string; liveAllowed: boolean; siteUrl: string };
export type Refusal = { ok: false; reason: string; message?: string; retry: boolean };
const no = (reason: string, retry = false, message?: string): Refusal => ({ ok: false, reason, retry, ...(message ? { message } : {}) });

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function setup(config: Config): { ok: true; mode: KeyMode; site: string } | Refusal {
  const key = readKeyMode(config.secretKey, config.liveAllowed);
  if (!key.ok) return no(key.reason);
  // Clients come back to this one address, set by the platform. Shoppers too, unless they pay on the client's own website (shopAddress below).
  try { const url = new URL(config.siteUrl); if (url.protocol === "https:" && !url.username && !url.password) return { ok: true, mode: key.mode, site: url.origin }; } catch { /* below */ }
  return no("site_address_invalid");
}
async function ask<T>(deps: Deps, build: () => StripeRequest, read: (answer: StripeAnswer) => T): Promise<T | { ok: false; kind: "refused" | "unknown"; reason: string }> {
  let request: StripeRequest;
  try { request = build(); } catch { return { ok: false, kind: "refused", reason: "request_invalid" }; }
  try { return read(await deps.send(request)); } catch { return { ok: false, kind: "unknown", reason: "stripe_unreachable" }; }
}

// ------------------------------------------------------------------------------------------------ the shopper
export type ShopperResult = { ok: true; state: "pay"; url: string; session_id: string; order_number: string } | { ok: true; state: "paid" | "open" | "closed"; order_number: string; total: number; currency: string; test: boolean; url?: string } | Refusal;
const seen = (order: CardOrder, state: "paid" | "open" | "closed", url = ""): ShopperResult =>
  ({ ok: true, state, order_number: order.order_number, total: Number(order.total ?? 0), currency: order.currency, test: !order.livemode, ...(url ? { url } : {}) });

// The websites among a client's projects. A store-only project (its repository ends in "-storefront") is a store by itself and has no /shop page to come back to.
export const websitesOnFile = (rows: { production_url: string | null; github_repo: string | null }[]) =>
  rows.filter((row) => row.production_url && !/-storefront$/i.test(row.github_repo ?? "")).map((row) => row.production_url as string);

// Where the shopper comes back to: the store on our own address, or the shop on the client's own website when they pay from there. "from" is only a question: an address
// that is not on file for THIS store's client gets our own address, never a refusal and never a redirect to somewhere unknown.
async function shopAddress(from: string, slug: string, ours: string, deps: Deps): Promise<string> {
  const asked = siteOrigin(from);
  const website = asked && asked !== ours && (await deps.websites(slug)).some((address) => siteOrigin(address) === asked);
  return website ? `${asked}/shop` : `${ours}/store/${slug}`;
}

export async function startCardOrder(input: { slug: string; items: unknown; customer: unknown; from?: string }, deps: Deps, config: Config): Promise<ShopperResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  if (!slugPattern.test(input.slug || "") || input.slug.length > 120) return no("store_invalid");

  // Asked before anything is saved or held. No answer means "try again" and not our own address: the same payment sent to Stripe twice must name the same address both times.
  let store: string;
  try { store = await shopAddress(input.from ?? "", input.slug, ready.site, deps); } catch { return no("website_not_read", true); }

  let placed;
  try { placed = await deps.createOrder({ slug: input.slug, items: input.items, customer: input.customer, live: ready.mode === "live" }); } catch { return no("order_not_saved", true); }
  if (!placed.ok) return no("order_refused", false, placed.message);
  const order = placed.order;
  if (order.livemode !== (ready.mode === "live")) return no("mode_mismatch");
  if (order.status === "paid") return no("already_paid");
  if (order.status !== "creating" && order.status !== "open") return no("start_again"); // this checkout was closed before; the page starts a fresh one

  // The same checkout sent twice: hand back the page that already exists.
  if (order.session_id) {
    const known = await ask(deps, () => buildSessionReadRequest(config.secretKey, order.account_id, order.session_id!), (answer) => readSession(answer, ready.mode));
    if (!known.ok) return no(known.reason, true);
    if (known.session.status === "open" && known.session.url) return { ok: true, state: "pay", url: known.session.url, session_id: known.session.sessionId, order_number: order.order_number };
    return no("start_again");
  }

  // Stripe needs a page to stay open for at least 30 minutes. A checkout that was saved long ago and never got its page cannot have one any more: free its stock, start a fresh one.
  if (order.expires_at - deps.nowSeconds() < 31 * 60) {
    try { await deps.closed({ paymentId: order.payment_id, sessionId: null, accountId: order.account_id, outcome: "failed" }); } catch { /* the hold ends by itself */ }
    return no("start_again");
  }

  const page = await ask(deps, () => buildSessionRequest(config.secretKey, {
    paymentId: order.payment_id, accountId: order.account_id, currency: order.currency, amountMinor: order.amount_minor, shippingMinor: order.shipping_minor, lines: order.lines,
    orderNumber: order.order_number, email: order.email, expiresAt: order.expires_at, successUrl: `${store}?card=done&session={CHECKOUT_SESSION_ID}`, cancelUrl: `${store}?card=back`,
  }), (answer) => readSession(answer, ready.mode));
  if (!page.ok) {
    if (page.kind === "unknown") return no(page.reason, true); // the same key again gives the same page, so nothing is lost
    // Stripe said no for certain: free the stock now, and check whether this store may still take cards at all.
    try { await deps.closed({ paymentId: order.payment_id, sessionId: null, accountId: order.account_id, outcome: "failed" }); } catch { /* the hold ends by itself */ }
    await refreshStatus(order.account_id, deps, config, ready.mode);
    return no(page.reason);
  }
  const { session } = page;
  // The page Stripe made must be the one we asked for. Otherwise the shopper is not sent there.
  if (session.paymentId !== order.payment_id || session.amountMinor !== order.amount_minor || session.currency !== order.currency || !session.url) return no("page_does_not_match", true);
  let recorded = false;
  try { recorded = await deps.sessionOpened(order.payment_id, session.sessionId); } catch { /* below */ }
  if (!recorded) return no("page_not_recorded", true); // the page was never shown to anyone and runs out by itself
  return { ok: true, state: "pay", url: session.url, session_id: session.sessionId, order_number: order.order_number };
}

// Settles an order from what Stripe says about its payment page, so a late or lost signal never leaves a shopper guessing.
async function settle(order: CardOrder, session: SessionFacts, deps: Deps): Promise<ShopperResult> {
  try {
    if (session.paid) {
      const saved = await deps.paid(session, order.account_id);
      return saved.ok && saved.known ? seen(order, "paid") : no("payment_needs_a_person");
    }
    if (session.status === "expired") { await deps.closed({ paymentId: null, sessionId: session.sessionId, accountId: order.account_id, outcome: "cancelled" }); return seen(order, "closed"); }
  } catch { return no("not_saved", true); }
  return seen(order, "open", session.url);
}
async function find(input: { slug: string; sessionId: string }, deps: Deps): Promise<CardOrder | Refusal> {
  if (!slugPattern.test(input.slug || "") || !sessionPattern.test(input.sessionId || "")) return no("not_found");
  try { return await deps.lookup(input.slug, input.sessionId) ?? no("not_found"); } catch { return no("not_read", true); }
}

export async function checkCardOrder(input: { slug: string; sessionId: string }, deps: Deps, config: Config): Promise<ShopperResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  const order = await find(input, deps);
  if ("ok" in order) return order;
  if (order.status === "paid") return seen(order, "paid");
  if (order.status !== "open") return seen(order, "closed");
  const now = await ask(deps, () => buildSessionReadRequest(config.secretKey, order.account_id, input.sessionId), (answer) => readSession(answer, ready.mode));
  return now.ok ? settle(order, now.session, deps) : no(now.reason, true);
}

// The shopper came back without paying: close the payment page FIRST, and only then give the items back, so nobody can pay for an order that is gone.
export async function leaveCardOrder(input: { slug: string; sessionId: string }, deps: Deps, config: Config): Promise<ShopperResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  const order = await find(input, deps);
  if ("ok" in order) return order;
  if (order.status === "paid") return seen(order, "paid");
  if (order.status !== "open") return seen(order, "closed");
  const ended = await ask(deps, () => buildSessionExpireRequest(config.secretKey, order.account_id, input.sessionId), (answer) => readSession(answer, ready.mode));
  if (ended.ok) return settle(order, ended.session, deps);
  // Stripe refuses to close a page that is already paid or already over: ask which of the two it is.
  return ended.kind === "refused" ? checkCardOrder(input, deps, config) : no(ended.reason, true);
}

// ------------------------------------------------------------------------------------------------ the client
export type AccountResult = { ok: true; status: string; on: boolean; live: boolean; url?: string } | Refusal;
const facts = (row: AccountRow, url = ""): AccountResult => ({ ok: true, status: row.status, on: row.card_checkout_on, live: row.livemode === true, ...(url ? { url } : {}) });

async function refreshStatus(accountId: string, deps: Deps, config: Config, mode: KeyMode): Promise<string | null> {
  const now = await ask(deps, () => buildAccountReadRequest(config.secretKey, accountId), (answer) => readAccount(answer, mode));
  if (!now.ok || now.accountId !== accountId) return null;
  try { await deps.accountStatus(accountId, now.status); return now.status; } catch { return null; }
}
// Asks Stripe for the real refund total and saves exactly that.
async function settleRefunds(accountId: string, intentId: string, deps: Deps, config: Config): Promise<{ ok: true; totalMinor: number } | { ok: false; retry: boolean }> {
  const now = await ask(deps, () => buildRefundListRequest(config.secretKey, accountId, intentId), readRefundList);
  if (!now.ok) return { ok: false, retry: now.kind === "unknown" };
  await deps.refundTotal(accountId, intentId, now.totalRefundedMinor);
  return { ok: true, totalMinor: now.totalRefundedMinor };
}
async function digest(text: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Opens Stripe's own sign-up page. The client types their business and bank details there; none of it passes through here.
export async function connectAccount(input: { clientId: string; email: string }, deps: Deps, config: Config): Promise<AccountResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  let row: AccountRow | null;
  try { row = await deps.account(input.clientId); } catch { return no("not_read", true); }
  if (!row) return no("client_not_found");
  if (row.qa_only || ["denied", "archived", "dormant"].includes(row.client_status)) return no("client_not_allowed");
  const live = ready.mode === "live";
  if (row.account_id && row.livemode === true && !live) return no("mode_mismatch");
  if (!row.account_id || row.livemode !== live || row.status === "disconnected") {
    const wanted = { email: input.email.trim().toLowerCase(), storeName: row.store_name || "Online store", currency: row.currency, country: "US" };
    const repeatKey = `store-account-${row.client_id}-${ready.mode}-${await digest(JSON.stringify([wanted, row.account_id]))}`;
    const made = await ask(deps, () => buildAccountRequest(config.secretKey, { ...wanted, idempotencyKey: repeatKey }), (answer) => readAccount(answer, ready.mode));
    if (!made.ok) return no(made.reason, made.kind === "unknown");
    try { row = await deps.saveAccount(row.client_id, made.accountId, live); } catch { return no("not_saved", true); }
  }
  const accountId = row.account_id;
  if (!accountId) return no("not_saved", true);
  const back = `${ready.site}/client/commerce/live`;
  const link = await ask(deps, () => buildAccountLinkRequest(config.secretKey, { accountId, returnUrl: `${back}?stripe=back`, refreshUrl: `${back}?stripe=again` }), readAccountLink);
  return link.ok ? facts(row, link.url) : no(link.reason, link.kind === "unknown");
}

// Coming back from Stripe proves nothing by itself, so the real state is always asked from Stripe.
export async function refreshAccount(input: { clientId: string }, deps: Deps, config: Config): Promise<AccountResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  try {
    const row = await deps.account(input.clientId);
    if (!row) return no("client_not_found");
    if (!row.account_id) return facts(row);
    if (row.livemode !== (ready.mode === "live")) return facts({ ...row, status: "none", card_checkout_on: false }); // left over from testing: connect again
    if (row.status === "disconnected") return facts(row);
    const status = await refreshStatus(row.account_id, deps, config, ready.mode);
    return status ? facts({ ...row, status }) : no("not_read", true);
  } catch { return no("not_read", true); }
}

export async function switchCards(input: { clientId: string; on: boolean }, deps: Deps): Promise<AccountResult> {
  try { return facts(await deps.switchCards(input.clientId, input.on)); } catch { return no("not_saved", true); }
}

export type RefundResult = { ok: true; refunded_minor: number; full: boolean } | Refusal;
// amountMinor null means everything that is left. The database only learns about it after Stripe says the money is on its way back.
export async function refundOrder(input: { clientId: string; orderId: string; amountMinor: number | null }, deps: Deps, config: Config): Promise<RefundResult> {
  const ready = setup(config);
  if (!ready.ok) return ready;
  if (!uuidPattern.test(input.orderId || "")) return no("not_found");
  let row: RefundRow | null;
  try { row = await deps.refundStart(input.clientId, input.orderId); } catch { return no("not_read", true); }
  if (!row) return no("not_found");
  if (row.status !== "paid" || !row.payment_intent_id) return no("not_paid");
  if (row.livemode !== (ready.mode === "live")) return no("mode_mismatch");
  const left = row.amount_minor - row.refunded_minor;
  const amount = input.amountMinor ?? left;
  if (left <= 0) return no("already_refunded");
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > left) return no("amount_invalid");
  const { payment_id: paymentId, account_id: accountId, payment_intent_id: intentId, refunded_minor: alreadyMinor, attempt = 0 } = row;
  const done = await ask(deps, () => buildRefundRequest(config.secretKey, { paymentId, accountId, intentId, amountMinor: amount, alreadyMinor, attempt }), readRefund);
  if (!done.ok) return no(done.reason, done.kind === "unknown");
  // If saving fails here the money still went back; Stripe's own signal records it a moment later.
  let total = done.totalRefundedMinor;
  try {
    if (attempt > 0) { // an earlier refund bounced, so only the list of refunds can be trusted for the total
      const settled = await settleRefunds(accountId, intentId, deps, config);
      if (!settled.ok) return no("refunded_not_saved");
      total = settled.totalMinor;
    } else await deps.refunded(accountId, intentId, total);
  } catch { return no("refunded_not_saved"); }
  return { ok: true, refunded_minor: total, full: total >= row.amount_minor };
}

// ------------------------------------------------------------------------------------------------ Stripe's signed signal
// 200 = dealt with or not ours. 4xx = not really from Stripe. 500 = we could not save it, so Stripe sends it again later.
export async function handleStoreEvent(input: { raw: string; signature: string; webhookSecret: string }, deps: Deps, config: Config): Promise<{ status: number; result: string }> {
  if (!(await signatureOk(input.raw, input.signature, input.webhookSecret, deps.nowSeconds()))) return { status: 400, result: "signature_invalid" };
  const ready = setup(config);
  if (!ready.ok) return { status: 500, result: ready.reason };
  const event = readEvent(input.raw, ready.mode);
  try {
    if (event.kind === "ignore") return { status: 200, result: event.reason };
    if (event.kind === "disconnected") { await deps.accountStatus(event.accountId, "disconnected"); return { status: 200, result: "disconnected" }; }
    if (event.kind === "account_changed") {
      // The message only says "something changed", so Stripe is asked how the account stands. The client hears about it when cards stop working.
      const now = await ask(deps, () => buildAccountReadRequest(config.secretKey, event.accountId), (answer) => readAccount(answer, ready.mode));
      if (!now.ok) return now.kind === "unknown" ? { status: 500, result: "not_read" } : { status: 200, result: "not_ours" };
      await deps.accountStatus(event.accountId, now.status);
      return { status: 200, result: "account_checked" };
    }
    const saved = event.kind === "paid" ? await deps.paid(event.session, event.accountId)
      : event.kind === "closed" ? await deps.closed({ paymentId: event.session.paymentId || null, sessionId: event.session.sessionId, accountId: event.accountId, outcome: event.outcome })
      : event.kind === "refunded" ? await deps.refunded(event.accountId, event.intentId, event.totalRefundedMinor)
      : event.kind === "dispute_closed" ? await deps.disputeClosed(event.accountId, event.intentId, event.lost, event.amountMinor)
      : await deps.problem(event.accountId, event.intentId, event.problem);
    // A bounced refund is money the store still has, so the order must be refundable again. Late or repeated news is settled the same way.
    if (saved.known !== false && ((event.kind === "problem" && event.problem === "refund_failed") || (event.kind === "refunded" && saved.bounced_before === true))) {
      const settled = await settleRefunds(event.accountId, event.intentId, deps, config);
      if (!settled.ok && settled.retry) return { status: 500, result: "not_read" };
    }
    // A refund that arrives before its payment was saved: ask Stripe to send it again.
    if (event.kind === "refunded" && saved.reason === "not_paid") return { status: 500, result: "too_early" };
    return { status: 200, result: saved.known === false ? "not_ours" : saved.ok ? event.kind : saved.reason || "flagged" };
  } catch { return { status: 500, result: "not_saved" }; }
}

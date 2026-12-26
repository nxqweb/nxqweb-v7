// Stripe request builders and answer readers for store card payments. Pure: no network, no environment, no logging.
// The money goes straight into the STORE's own Stripe account (a "direct charge"): every payment and refund request names that account in the Stripe-Account header,
// and there is no platform fee in any request.
//
// Safety rules:
//  1. A TEST key is the default. A live key is refused unless live payments are switched on, and every answer must be in the same mode as the key.
//  2. Amounts are whole minor units (cents) that the database worked out. They are never read from the caller.
//  3. The page a shopper is sent to must be Stripe's own checkout page, and a client is only sent to Stripe's own sign-up page.
//  4. The secret key only ever goes into the Authorization header. It never appears in a body, address, result or error text.

export type KeyMode = "test" | "live";
export type StripeRequest = { url: string; method: "GET" | "POST"; headers: Record<string, string>; body?: string };
export type StripeAnswer = { status: number; text: string };
export type ReadFail = { ok: false; kind: "refused" | "unknown"; reason: string };

export const STRIPE_VERSION = "2026-12-16.endive"; // the released (not preview) version in Stripe's own Accounts v2 examples, read 2026-12-20
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const accountPattern = /^acct_[A-Za-z0-9]{4,120}$/;
const intentPattern = /^pi_[A-Za-z0-9_]{4,255}$/;
export const sessionPattern = /^cs_(test|live)_[A-Za-z0-9_]{4,255}$/;

export function readKeyMode(secretKey: string, liveAllowed: boolean): { ok: true; mode: KeyMode } | { ok: false; reason: string } {
  const match = /^(?:sk|rk)_(test|live)_[A-Za-z0-9_]{8,250}$/.exec(secretKey || "");
  if (!match) return { ok: false, reason: "stripe_key_missing_or_malformed" };
  const mode = match[1] as KeyMode;
  return mode === "live" && !liveAllowed ? { ok: false, reason: "live_mode_not_allowed" } : { ok: true, mode };
}

// Plain text for Stripe (names). Control characters become spaces; length is capped.
export function cleanText(value: unknown, max: number): string {
  const printable = [...String(value ?? "")].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("");
  return printable.replace(/\s+/g, " ").trim().slice(0, max);
}
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
const need = (ok: boolean, words: string) => { if (!ok) throw new Error(words); };
const needUrl = (value: string) => need(/^https:\/\/[^\s]+$/.test(value) && value.length <= 1000, "Return address is invalid.");

const base = (key: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_VERSION, ...extra });
const form = (key: string, path: string, params: URLSearchParams, extra: Record<string, string>): StripeRequest =>
  ({ url: `https://api.stripe.com/v1/${path}`, method: "POST", headers: base(key, { "Content-Type": "application/x-www-form-urlencoded", ...extra }), body: params.toString() });
const json = (key: string, path: string, body: unknown, extra: Record<string, string>): StripeRequest =>
  ({ url: `https://api.stripe.com/v2/core/${path}`, method: "POST", headers: base(key, { "Content-Type": "application/json", ...extra }), body: JSON.stringify(body) });

// ---------------------------------------------------------------- the client's own Stripe account
// The client gets a full Stripe account: their own dashboard and payouts, Stripe collects its fees from them, and Stripe carries the loss risk, not the platform.
export function buildAccountRequest(key: string, input: { email: string; storeName: string; currency: string; country: string; idempotencyKey: string }): StripeRequest {
  need(isEmail(input.email), "Email is invalid.");
  need(/^[A-Z]{2}$/.test(input.country) && /^[A-Za-z]{3}$/.test(input.currency), "Country or currency is invalid.");
  return json(key, "accounts", {
    contact_email: input.email,
    display_name: cleanText(input.storeName, 100) || "Online store",
    dashboard: "full",
    identity: { country: input.country },
    configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    defaults: { currency: input.currency.toLowerCase(), responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
    include: ["configuration.merchant", "requirements"],
  }, { "Idempotency-Key": input.idempotencyKey });
}
export function buildAccountLinkRequest(key: string, input: { accountId: string; returnUrl: string; refreshUrl: string }): StripeRequest {
  need(accountPattern.test(input.accountId), "Account is invalid.");
  needUrl(input.returnUrl); needUrl(input.refreshUrl);
  // Stripe works out by itself what the account still needs. Naming the configurations is refused since version 2026-09-30.
  return json(key, "account_links", {
    account: input.accountId,
    use_case: { type: "account_onboarding", account_onboarding: { collection_options: { fields: "eventually_due" }, return_url: input.returnUrl, refresh_url: input.refreshUrl } },
  }, {});
}
export function buildAccountReadRequest(key: string, accountId: string): StripeRequest {
  need(accountPattern.test(accountId), "Account is invalid.");
  return { url: `https://api.stripe.com/v2/core/accounts/${accountId}?include[0]=configuration.merchant&include[1]=requirements`, method: "GET", headers: base(key) };
}

// ---------------------------------------------------------------- the shopper's payment page
export type SessionInput = {
  paymentId: string; accountId: string; currency: string; amountMinor: number; shippingMinor: number;
  lines: { name: string; unit_minor: number; quantity: number }[]; orderNumber: string; email: string; successUrl: string; cancelUrl: string; expiresAt: number;
};
const wholeMoney = (value: number) => Number.isSafeInteger(value) && value >= 0;
export function buildSessionRequest(key: string, input: SessionInput): StripeRequest {
  need(uuidPattern.test(input.paymentId) && accountPattern.test(input.accountId), "Payment or account is invalid.");
  need(isEmail(input.email) && /^[A-Za-z]{3}$/.test(input.currency) && Number.isInteger(input.expiresAt), "Order details are invalid.");
  need(input.lines.length >= 1 && input.lines.length <= 25 && input.lines.every((line) => wholeMoney(line.unit_minor) && Number.isInteger(line.quantity) && line.quantity >= 1), "Order lines are invalid.");
  // What the shopper sees line by line must add up to the order total the database will compare against, or no page is made at all.
  const sum = input.lines.reduce((all, line) => all + line.unit_minor * line.quantity, 0) + input.shippingMinor;
  need(wholeMoney(input.shippingMinor) && wholeMoney(input.amountMinor) && sum === input.amountMinor && sum > 0, "Order lines do not add up to the total.");
  needUrl(input.successUrl); needUrl(input.cancelUrl);
  const params = new URLSearchParams({
    mode: "payment",
    // Cards, and with them Apple Pay and Google Pay. No slow bank methods: an order is either paid or it is not.
    // The older name, payment_method_types, is refused since version 2026-09-30.
    "allowed_payment_method_types[0]": "card",
    // Link stays off the page: Stripe adds its bank and Klarna choices through Link, and they can only be left out together with it (Stripe's Link pages, read 2026-12-23).
    "wallet_options[link][display]": "never",
    client_reference_id: input.paymentId,
    customer_email: input.email,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    expires_at: String(input.expiresAt),
    // The shopper is charged exactly the store's price in the store's currency, so the amounts can be compared to the cent.
    "adaptive_pricing[enabled]": "false",
    allow_promotion_codes: "false",
    submit_type: "pay",
    "metadata[payment_id]": input.paymentId,
    "metadata[order_number]": cleanText(input.orderNumber, 60),
    "payment_intent_data[description]": `Order ${cleanText(input.orderNumber, 60)}`,
    "payment_intent_data[receipt_email]": input.email,
    "payment_intent_data[metadata][payment_id]": input.paymentId,
    "payment_intent_data[metadata][order_number]": cleanText(input.orderNumber, 60),
  });
  const lines = input.shippingMinor > 0 ? [...input.lines, { name: "Shipping", unit_minor: input.shippingMinor, quantity: 1 }] : input.lines;
  lines.forEach((line, index) => {
    params.set(`line_items[${index}][quantity]`, String(line.quantity));
    params.set(`line_items[${index}][price_data][currency]`, input.currency.toLowerCase());
    params.set(`line_items[${index}][price_data][unit_amount]`, String(line.unit_minor));
    params.set(`line_items[${index}][price_data][product_data][name]`, cleanText(line.name, 200) || "Item");
  });
  // The payment id is the repeat-safe key: the same payment can only ever give the same page.
  return form(key, "checkout/sessions", params, { "Stripe-Account": input.accountId, "Idempotency-Key": `card-${input.paymentId}` });
}
export function buildSessionReadRequest(key: string, accountId: string, sessionId: string): StripeRequest {
  need(accountPattern.test(accountId) && sessionPattern.test(sessionId), "Session is invalid.");
  return { url: `https://api.stripe.com/v1/checkout/sessions/${sessionId}`, method: "GET", headers: base(key, { "Stripe-Account": accountId }) };
}
export function buildSessionExpireRequest(key: string, accountId: string, sessionId: string): StripeRequest {
  need(accountPattern.test(accountId) && sessionPattern.test(sessionId), "Session is invalid.");
  return form(key, `checkout/sessions/${sessionId}/expire`, new URLSearchParams(), { "Stripe-Account": accountId });
}
export function buildRefundRequest(key: string, input: { paymentId: string; accountId: string; intentId: string; amountMinor: number; alreadyMinor: number; attempt?: number }): StripeRequest {
  need(uuidPattern.test(input.paymentId) && accountPattern.test(input.accountId) && intentPattern.test(input.intentId), "Payment is invalid.");
  need(Number.isSafeInteger(input.amountMinor) && input.amountMinor > 0 && wholeMoney(input.alreadyMinor), "Refund amount is invalid.");
  const params = new URLSearchParams({ payment_intent: input.intentId, amount: String(input.amountMinor), reason: "requested_by_customer", "expand[0]": "charge", "metadata[payment_id]": input.paymentId });
  // A double press repeats the key and gives the same refund. A second, later refund has a different "already" part, and a refund that bounced
  // (the total went back down) counts as a new try, or Stripe would answer with the bounced one again.
  const retry = input.attempt && input.attempt > 0 ? `-again${input.attempt}` : "";
  return form(key, "refunds", params, { "Stripe-Account": input.accountId, "Idempotency-Key": `refund-${input.paymentId}-${input.alreadyMinor}-${input.amountMinor}${retry}` });
}
export function buildRefundListRequest(key: string, accountId: string, intentId: string): StripeRequest {
  need(accountPattern.test(accountId) && intentPattern.test(intentId), "Payment is invalid.");
  return { url: `https://api.stripe.com/v1/refunds?payment_intent=${intentId}&limit=100`, method: "GET", headers: base(key, { "Stripe-Account": accountId }) };
}

// ---------------------------------------------------------------- reading answers
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);
function parse(text: string): Row | null { try { const value = JSON.parse(text); return isRow(value) ? value : null; } catch { return null; } }
const deep = (value: unknown, ...path: string[]): unknown => path.reduce<unknown>((at, key) => (isRow(at) ? at[key] : undefined), value);

// A 4xx answer (except 408, 409 and 429) means Stripe definitely did NOT do it. Everything else is "unknown": repeat the same request later.
function failure(answer: StripeAnswer): ReadFail {
  const definite = answer.status >= 400 && answer.status < 500 && ![408, 409, 429].includes(answer.status);
  const raw = cleanText(deep(parse(answer.text), "error", "code") || deep(parse(answer.text), "error", "type"), 100);
  // Only Stripe's own short lowercase codes are kept. Any other text is dropped, in case it repeats something private.
  return { ok: false, kind: definite ? "refused" : "unknown", reason: /^[a-z]+(_[a-z0-9]+){0,14}$/.test(raw) ? raw : `stripe_status_${answer.status}` };
}
const good = (answer: StripeAnswer) => answer.status >= 200 && answer.status < 300;
const odd = (reason: string): ReadFail => ({ ok: false, kind: "unknown", reason });

// "ready" only when Stripe says this account may take cards today. "restricted" means Stripe wants something from the client.
export type AccountStatus = "onboarding" | "ready" | "restricted";
export function readAccount(answer: StripeAnswer, mode: KeyMode): { ok: true; accountId: string; status: AccountStatus } | ReadFail {
  if (!good(answer)) return failure(answer);
  const body = parse(answer.text);
  if (!body || typeof body.id !== "string" || !accountPattern.test(body.id)) return odd("account_answer_unusable");
  if (body.livemode !== (mode === "live")) return odd("account_mode_mismatch");
  const cards = deep(body, "configuration", "merchant", "capabilities", "card_payments", "status");
  return { ok: true, accountId: body.id, status: body.closed === true ? "restricted" : cards === "active" ? "ready" : cards === "restricted" || cards === "unsupported" || cards === "rejected" ? "restricted" : "onboarding" };
}
export function readAccountLink(answer: StripeAnswer): { ok: true; url: string } | ReadFail {
  if (!good(answer)) return failure(answer);
  const page = stripePage(deep(parse(answer.text), "url"), (host) => host === "connect.stripe.com" || host === "accounts.stripe.com" || host === "dashboard.stripe.com");
  return page ? { ok: true, url: page } : odd("account_link_unusable");
}
function stripePage(value: unknown, allowed: (host: string) => boolean): string {
  try { const url = new URL(String(value ?? "")); return url.protocol === "https:" && !url.username && !url.password && !url.port && allowed(url.hostname) ? url.toString() : ""; } catch { return ""; }
}

export type SessionFacts = { sessionId: string; status: string; paid: boolean; amountMinor: number; currency: string; intentId: string; livemode: boolean; paymentId: string; url: string };
// One reader for a session whether it came from an answer or from a signed event.
export function sessionFacts(value: unknown): SessionFacts | null {
  if (!isRow(value) || typeof value.id !== "string" || !sessionPattern.test(value.id) || value.mode !== "payment") return null;
  const intent = typeof value.payment_intent === "string" ? value.payment_intent : String(deep(value, "payment_intent", "id") ?? "");
  const paymentId = String(value.client_reference_id ?? "");
  return {
    sessionId: value.id, status: String(value.status ?? ""), paid: value.payment_status === "paid" && intentPattern.test(intent), amountMinor: Number(value.amount_total ?? 0),
    currency: String(value.currency ?? "").toUpperCase(), intentId: intentPattern.test(intent) ? intent : "", livemode: value.livemode === true, paymentId: uuidPattern.test(paymentId) ? paymentId : "",
    url: stripePage(value.url, (host) => host === "checkout.stripe.com"),
  };
}
export function readSession(answer: StripeAnswer, mode: KeyMode): { ok: true; session: SessionFacts } | ReadFail {
  if (!good(answer)) return failure(answer);
  const session = sessionFacts(parse(answer.text));
  if (!session) return odd("session_answer_unusable");
  return session.livemode === (mode === "live") && session.sessionId.startsWith(`cs_${mode}_`) ? { ok: true, session } : odd("session_mode_mismatch");
}
// The answer to a refund carries the charge, whose running total is what the database wants.
export function readRefund(answer: StripeAnswer): { ok: true; status: string; totalRefundedMinor: number } | ReadFail {
  if (!good(answer)) return failure(answer);
  const body = parse(answer.text);
  const status = String(body?.status ?? "");
  const total = Number(deep(body, "charge", "amount_refunded"));
  if (!body || body.object !== "refund" || !Number.isSafeInteger(total) || total < 0) return odd("refund_answer_unusable");
  if (status === "failed" || status === "canceled") return { ok: false, kind: "refused", reason: "refund_failed" };
  return { ok: true, status, totalRefundedMinor: total };
}
// What really went back: every refund of the payment except the ones that failed or were cancelled.
export function readRefundList(answer: StripeAnswer): { ok: true; totalRefundedMinor: number } | ReadFail {
  if (!good(answer)) return failure(answer);
  const body = parse(answer.text);
  if (!body || !Array.isArray(body.data) || body.has_more === true) return odd("refund_list_unusable");
  let total = 0;
  for (const refund of body.data) {
    const amount = Number(deep(refund, "amount"));
    if (!wholeMoney(amount)) return odd("refund_list_unusable");
    if (!["failed", "canceled"].includes(String(deep(refund, "status")))) total += amount;
  }
  return { ok: true, totalRefundedMinor: total };
}

// ---------------------------------------------------------------- signed events from the stores' accounts
const encoder = new TextEncoder();
export async function signatureOk(raw: string, header: string, secret: string, nowSeconds: number): Promise<boolean> {
  const parts = header.split(",").map((part) => part.trim().split("="));
  const at = parts.find(([name]) => name === "t")?.[1] || "";
  const given = parts.filter(([name, value]) => name === "v1" && /^[0-9a-f]{64}$/.test(value || "")).map(([, value]) => value);
  if (!secret || !/^\d{1,12}$/.test(at) || Math.abs(nowSeconds - Number(at)) > 300 || given.length === 0) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${at}.${raw}`)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return given.some((value) => { let diff = 0; for (let i = 0; i < 64; i += 1) diff |= value.charCodeAt(i) ^ expected.charCodeAt(i); return diff === 0; });
}

export type StoreEvent =
  | { kind: "paid"; accountId: string; session: SessionFacts }
  | { kind: "closed"; accountId: string; session: SessionFacts; outcome: "expired" | "failed" }
  | { kind: "refunded"; accountId: string; intentId: string; totalRefundedMinor: number }
  | { kind: "problem"; accountId: string; intentId: string; problem: "disputed" | "refund_failed" }
  | { kind: "dispute_closed"; accountId: string; intentId: string; lost: boolean; amountMinor: number }
  | { kind: "account_changed"; accountId: string }
  | { kind: "disconnected"; accountId: string }
  | { kind: "ignore"; reason: string };
export function readEvent(raw: string, mode: KeyMode): StoreEvent {
  const event = parse(raw);
  const accountId = String(event?.account ?? "");
  if (!event || !accountPattern.test(accountId)) return { kind: "ignore", reason: "not_a_store_account_event" };
  if (event.livemode !== (mode === "live")) return { kind: "ignore", reason: "other_mode" };
  const type = String(event.type ?? "");
  const object = deep(event, "data", "object");
  if (type === "account.application.deauthorized") return { kind: "disconnected", accountId };
  if (type === "account.updated") return { kind: "account_changed", accountId };
  if (type.startsWith("checkout.session.")) {
    const session = sessionFacts(object);
    if (!session) return { kind: "ignore", reason: "not_a_payment_session" };
    if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && session.paid) return { kind: "paid", accountId, session };
    if (type === "checkout.session.expired") return { kind: "closed", accountId, session, outcome: "expired" };
    if (type === "checkout.session.async_payment_failed") return { kind: "closed", accountId, session, outcome: "failed" };
    return { kind: "ignore", reason: "session_not_settled" };
  }
  const intentId = String(deep(object, "payment_intent") ?? "");
  if (!intentPattern.test(intentId)) return { kind: "ignore", reason: "no_payment" };
  if (type === "charge.refunded") {
    const total = Number(deep(object, "amount_refunded"));
    return Number.isSafeInteger(total) && total > 0 ? { kind: "refunded", accountId, intentId, totalRefundedMinor: total } : { kind: "ignore", reason: "no_amount" };
  }
  if (type === "charge.dispute.created") return { kind: "problem", accountId, intentId, problem: "disputed" };
  if (type === "charge.dispute.closed") {
    const amount = Number(deep(object, "amount"));
    return wholeMoney(amount) ? { kind: "dispute_closed", accountId, intentId, lost: deep(object, "status") === "lost", amountMinor: amount } : { kind: "ignore", reason: "no_amount" };
  }
  if (type === "refund.failed") return { kind: "problem", accountId, intentId, problem: "refund_failed" };
  return { kind: "ignore", reason: "not_needed" };
}
